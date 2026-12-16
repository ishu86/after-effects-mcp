import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';

import { encodePng, decodePng, buildContactSheetPng } from './contactSheet.js';
import { decodeWavBuffer, analyzeDecodedAudio, analyzeAudioFile } from './audioAnalyzer.js';
import {
	generateExecuteExtendscript,
	generateBatchCommands,
	generateSetKeyframesBatch,
	generateDeleteKeyframes,
	generateSetPropertyValue,
	generateGetKeyframes,
	generateCreatePath,
	generateModifyLayer,
	generateDuplicateLayer,
	generateCenterAnchorPoint,
	generateModifyTextLayer,
	generateRenderContactSheet
} from './scriptGenerator.js';
import { formatKeyframeValue, generateJustification } from './generators/helpers.js';

function createSyntheticBeatWav(bpm: number, durationSec: number, sampleRate = 22050): Buffer {
	const totalSamples = Math.floor(durationSec * sampleRate);
	const pcm = Buffer.alloc(totalSamples * 2);
	const beatInterval = 60 / bpm;

	for (let i = 0; i < totalSamples; i++) {
		const t = i / sampleRate;
		const phaseInBeat = t % beatInterval;
		let sample = 0;
		if (phaseInBeat < 0.07) {
			const env = Math.exp(-phaseInBeat * 45);
			const lowKick = Math.sin(2 * Math.PI * 65 * phaseInBeat) * 0.75;
			const highClick = Math.sin(2 * Math.PI * 2400 * phaseInBeat) * Math.exp(-phaseInBeat * 180) * 0.35;
			sample = (lowKick + highClick) * env;
		}
		const clamped = Math.max(-1, Math.min(1, sample));
		pcm.writeInt16LE(Math.round(clamped * 32767), i * 2);
	}

	const header = Buffer.alloc(44);
	header.write('RIFF', 0, 'ascii');
	header.writeUInt32LE(36 + pcm.length, 4);
	header.write('WAVE', 8, 'ascii');
	header.write('fmt ', 12, 'ascii');
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(1, 20);
	header.writeUInt16LE(1, 22);
	header.writeUInt32LE(sampleRate, 24);
	header.writeUInt32LE(sampleRate * 2, 28);
	header.writeUInt16LE(2, 32);
	header.writeUInt16LE(16, 34);
	header.write('data', 36, 'ascii');
	header.writeUInt32LE(pcm.length, 40);

	return Buffer.concat([header, pcm]);
}

describe('Contact sheet PNG codec and grid stitcher', () => {
	it('encodes, decodes, and stitches multi-frame contact sheets with HUD badges and cleans up temp frames', () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-mcp-cs-test-'));
		try {
			const w = 160;
			const h = 90;
			const framePaths: string[] = [];

			for (let f = 0; f < 4; f++) {
				const rgba = new Uint8Array(w * h * 4);
				for (let i = 0; i < w * h; i++) {
					rgba[i * 4] = (f * 60) & 0xff;
					rgba[i * 4 + 1] = 120;
					rgba[i * 4 + 2] = 220;
					rgba[i * 4 + 3] = 255;
				}
				const png = encodePng(w, h, rgba);
				const decoded = decodePng(png);
				assert.equal(decoded.width, w);
				assert.equal(decoded.height, h);
				assert.equal(decoded.data[0], (f * 60) & 0xff);

				const fp = path.join(tmpDir, `raw_${f}.png`);
				fs.writeFileSync(fp, png);
				framePaths.push(fp);
			}

			const sheet = buildContactSheetPng(
				{
					compId: 1,
					compName: 'Test Comp',
					compWidth: 1920,
					compHeight: 1080,
					frameRate: 30,
					outputDir: tmpDir,
					frames: framePaths.map((p, idx) => ({
						index: idx,
						time: idx * 0.5,
						frame: idx * 15,
						path: p
					}))
				},
				{ columns: 2, tileWidth: 240, fileName: 'sheet_out.png' }
			);

			assert.ok(fs.existsSync(sheet.contactSheetPath));
			assert.equal(sheet.columns, 2);
			assert.equal(sheet.rows, 2);
			for (const fp of framePaths) {
				assert.equal(fs.existsSync(fp), false);
			}

			const stitchedDecoded = decodePng(fs.readFileSync(sheet.contactSheetPath));
			assert.equal(stitchedDecoded.width, sheet.width);
			assert.equal(stitchedDecoded.height, sheet.height);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});

	it('caps tall composition tile dimensions and total sheet pixel budget, and cleans up partial frames on AE render error', () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-mcp-cs-tall-'));
		try {
			const tinyPng = encodePng(10, 40, new Uint8Array(10 * 40 * 4).fill(200));
			const framePaths: string[] = [];
			for (let f = 0; f < 24; f++) {
				const fp = path.join(tmpDir, `tall_${f}.png`);
				fs.writeFileSync(fp, tinyPng);
				framePaths.push(fp);
			}

			// 100x4000 comp with tileWidth=480 used to demand 480x19200 x 24 (~1 GB RGBA)
			const sheet = buildContactSheetPng(
				{
					compId: 2,
					compName: 'Vertical Banner',
					compWidth: 100,
					compHeight: 4000,
					frameRate: 30,
					outputDir: tmpDir,
					frames: framePaths.map((p, idx) => ({
						index: idx,
						time: idx * 0.25,
						frame: idx * 7,
						path: p
					}))
				},
				{ columns: 6, tileWidth: 480, fileName: 'tall_sheet.png' }
			);

			assert.ok(sheet.tileHeight <= 1920, `tileHeight should be capped, got ${sheet.tileHeight}`);
			assert.ok(sheet.width * sheet.height <= 16_777_216, `sheet pixels exceeded 16MP cap: ${sheet.width}x${sheet.height}`);
			assert.ok(fs.existsSync(sheet.contactSheetPath));

			// Verify ExtendScript frame loop removes earlier frame PNGs if a mid-batch frame throws
			const createdFiles: Set<string> = new Set();
			function FileMock(this: any, p: string) {
				this.fsName = p;
				this.length = 256;
				this.modified = new Date();
				Object.defineProperty(this, 'exists', {
					get: () => createdFiles.has(p)
				});
				this.remove = () => {
					createdFiles.delete(p);
					return true;
				};
			}
			function FolderMock(this: any, p: string) {
				this.fsName = p;
				this.exists = true;
				this.create = () => true;
			}
			let callIdx = 0;
			class CompMock {
				id = 9;
				name = 'SlowComp';
				width = 1920;
				height = 1080;
				frameRate = 30;
				frameDuration = 1 / 30;
				duration = 4;
				workAreaStart = 0;
				workAreaDuration = 4;
				time = 1.5;
				saveFrameToPng(_t: number, f: any) {
					callIdx++;
					createdFiles.add(f.fsName);
					if (callIdx === 3) {
						throw new Error('Frame render timed out');
					}
				}
			}
			const compInst = new CompMock();
			const script = generateRenderContactSheet({ count: 4, outputDir: tmpDir });
			assert.throws(() => {
				vm.runInNewContext(script, {
					CompItem: CompMock,
					File: FileMock,
					Folder: FolderMock,
					$: { sleep() {} },
					app: { project: { activeItem: compInst, numItems: 1, item: () => compInst } }
				});
			}, /Frame render timed out/);
			assert.equal(createdFiles.size, 0, 'Orphaned temp frame PNGs must be deleted on failure');
			assert.equal(compInst.time, 1.5, 'Original playhead time must be restored');
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});
});

describe('Audio beat & transient analyzer', () => {
	it('accurately detects 120 BPM kicks, avoids drift on long clips, handles negative stretch, and rejects corrupt WAV chunks', () => {
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-mcp-wav-test-'));
		try {
			// 1. Corrupt WAV chunk with size 0xfffffff8 must throw immediately instead of freezing
			const poison = Buffer.alloc(44);
			poison.write('RIFF', 0, 'ascii');
			poison.writeUInt32LE(36, 4);
			poison.write('WAVE', 8, 'ascii');
			poison.write('JUNK', 12, 'ascii');
			poison.writeUInt32LE(0xfffffff8, 16);
			assert.throws(() => decodeWavBuffer(poison), /Truncated or corrupt WAV chunk/);

			const wavBuf = createSyntheticBeatWav(120, 4.0);
			const decoded = decodeWavBuffer(wavBuf);
			assert.equal(decoded.sampleRate, 22050);
			assert.ok(Math.abs(decoded.durationSec - 4.0) < 0.01);

			const direct = analyzeDecodedAudio(decoded, { audioPath: 'memory.wav', layerStartTime: 0, stretch: 100 });
			assert.ok(direct.estimatedBpm !== null && Math.abs(direct.estimatedBpm - 120) <= 3, `Expected ~120 BPM, got ${direct.estimatedBpm}`);
			assert.ok(direct.peakCount >= 7, `Expected >= 7 beats in 4s at 120 BPM, got ${direct.peakCount}`);
			assert.ok(direct.peaks.some(p => Math.abs(p.compTime - 0.5) <= 0.03));
			assert.ok(direct.peaks.some(p => Math.abs(p.compTime - 1.0) <= 0.03));

			// 2. Long 22050 Hz clip with exact click at 60.0s must not drift by 0.13s (hopSamples / sampleRate vs 0.01s)
			const sr = 22050;
			const longSamples = new Float32Array(sr * 62);
			const clickStart = sr * 60;
			for (let k = 0; k < 800; k++) {
				longSamples[clickStart + k] = Math.sin(2 * Math.PI * 1200 * (k / sr)) * Math.exp(-k / 150);
			}
			const longRes = analyzeDecodedAudio(
				{ sampleRate: sr, channels: 1, bitsPerSample: 16, durationSec: 62, samples: longSamples },
				{ audioPath: 'long.wav', sensitivity: 0.6 }
			);
			const hit60 = longRes.peaks.find(p => Math.abs(p.sourceTime - 60.0) <= 0.02);
			assert.ok(hit60, `Expected click near 60.00s without hop rounding drift, got peaks: ${JSON.stringify(longRes.peaks.slice(-3))}`);

			// 3. Reversed layer (stretch = -100, layerStartTime = 4.0, visible [0, 4]) maps sourceTime -> 4.0 - sourceTime
			const revSamples = new Float32Array(sr * 4);
			const pulseAt05 = Math.floor(0.5 * sr);
			const pulseAt30 = Math.floor(3.0 * sr);
			for (let k = 0; k < 900; k++) {
				revSamples[pulseAt05 + k] = Math.sin(2 * Math.PI * 900 * (k / sr)) * Math.exp(-k / 180) * 0.4;
				revSamples[pulseAt30 + k] = Math.sin(2 * Math.PI * 900 * (k / sr)) * Math.exp(-k / 180) * 1.0;
			}
			const revRes = analyzeDecodedAudio(
				{ sampleRate: sr, channels: 1, bitsPerSample: 16, durationSec: 4, samples: revSamples },
				{ audioPath: 'rev.wav', layerStartTime: 4.0, inPoint: 0, outPoint: 4.0, stretch: -100, sensitivity: 0.7 }
			);
			assert.equal(revRes.peaks.length, 2);
			// Sorted ascending by compTime: louder sourceTime=3.0s lands at compTime ~1.0s; quieter 0.5s lands at ~3.5s
			assert.ok(Math.abs(revRes.peaks[0].compTime - 1.0) <= 0.03, `Expected first comp peak near 1.0s, got ${revRes.peaks[0].compTime}`);
			assert.ok(Math.abs(revRes.peaks[1].compTime - 3.5) <= 0.03, `Expected second comp peak near 3.5s, got ${revRes.peaks[1].compTime}`);
			assert.ok(revRes.peaks[0].strength > revRes.peaks[1].strength);
			assert.throws(
				() => analyzeDecodedAudio(decoded, { audioPath: 'zero.wav', stretch: 0 }),
				/non-zero finite percentage/
			);

			const wavPath = path.join(tmpDir, 'beat.wav');
			fs.writeFileSync(wavPath, wavBuf);
			const shifted = analyzeAudioFile({
				audioPath: wavPath,
				layerName: 'DrumLoop.wav',
				layerStartTime: 1.25,
				inPoint: 1.25,
				outPoint: 5.25,
				stretch: 100
			});
			assert.ok(shifted.peaks.some(p => Math.abs(p.compTime - 1.75) <= 0.03));
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});
});

describe('Advanced script & batch generators', () => {
	it('supports both top-level return and expression scripts in generateExecuteExtendscript, and rejects invalid syntax', () => {
		const mockApp = {
			beginUndoGroup() {},
			endUndoGroup() {},
			project: { numItems: 7 }
		};

		const s1 = generateExecuteExtendscript({ script: 'return { count: app.project.numItems * 2 };' });
		const r1 = vm.runInNewContext(s1, { app: mockApp });
		assert.equal(r1.result.count, 14);

		const s2 = generateExecuteExtendscript({ script: '10 + 32' });
		const r2 = vm.runInNewContext(s2, { app: mockApp });
		assert.equal(r2.result, 42);

		assert.throws(() => generateExecuteExtendscript({ script: 'function broken( {' }), /syntax error/i);
	});

	it('rejects nested batch_commands and executes multi-step operations with stopOnError control', () => {
		assert.throws(
			() => generateBatchCommands({ operations: [{ tool: 'batch_commands', args: {} }] }),
			/Nested batch_commands/
		);

		const batchScript = generateBatchCommands({
			operations: [
				{ tool: 'execute_extendscript', args: { script: 'return "step1_ok";' } },
				{ tool: 'execute_extendscript', args: { script: 'return "step2_ok";' } }
			]
		});
		const out = vm.runInNewContext(batchScript, { app: {} });
		assert.equal(out.completedCount, 2);
		assert.equal(out.failedCount, 0);
		assert.equal(out.results[0].data.result, 'step1_ok');
		assert.equal(out.results[1].data.result, 'step2_ok');

		const abortScript = generateBatchCommands({
			stopOnError: true,
			operations: [
				{ tool: 'execute_extendscript', args: { script: 'throw new Error("boom");' } },
				{ tool: 'execute_extendscript', args: { script: 'return "should_not_run";' } }
			]
		});
		const abortOut = vm.runInNewContext(abortScript, { app: {} });
		assert.equal(abortOut.failedCount, 1);
		assert.equal(abortOut.completedCount, 0);
		assert.equal(abortOut.aborted, true);
		assert.equal(abortOut.results.length, 1);
	});

	it('authors spatial-linear, boolean, and RGB keyframes, rejects set_property_value on animated props, and writes static props once cleared', () => {
		const posKeys: any[] = [];
		const scaleKeys: any[] = [];
		const boolKeys: any[] = [];
		const colorKeys: any[] = [];

		assert.equal(formatKeyframeValue(true), '1');
		assert.equal(formatKeyframeValue(false), '0');
		assert.equal(formatKeyframeValue({ r: 1, g: 0.5, b: 0 }), '[1, 0.5, 0]');

		function makeMockProp(matchName: string, isSpatial: boolean, easeDims: number, store: any[]) {
			return {
				matchName,
				canVaryOverTime: true,
				isSpatial,
				dimensionsSeparated: false,
				value: isSpatial ? [960, 540] : [100, 100, 100],
				get numKeys() { return store.length; },
				addKey(t: number) {
					store.push({
						time: t,
						value: null,
						inInterp: 'LINEAR',
						outInterp: 'LINEAR',
						inEase: Array.from({ length: easeDims }, () => ({ speed: 0, influence: 33.333 })),
						outEase: Array.from({ length: easeDims }, () => ({ speed: 0, influence: 33.333 })),
						spatialIn: [10, 10],
						spatialOut: [-10, -10],
						autoBezier: true,
						continuous: true,
						roving: false
					});
					store.sort((a, b) => a.time - b.time);
					return store.findIndex(k => k.time === t) + 1;
				},
				removeKey(idx: number) { store.splice(idx - 1, 1); },
				nearestKeyIndex(t: number) {
					let best = 0;
					for (let i = 1; i < store.length; i++) {
						if (Math.abs(store[i].time - t) < Math.abs(store[best].time - t)) best = i;
					}
					return best + 1;
				},
				keyTime(idx: number) { return store[idx - 1].time; },
				keyValue(idx: number) { return store[idx - 1].value; },
				setValue(v: any) { this.value = v; },
				setValueAtTime(_t: number, _v: any) {
					throw new Error('setValueAtTime must not be called by set_property_value');
				},
				setValueAtKey(idx: number, v: any) { store[idx - 1].value = v; },
				keyInInterpolationType(idx: number) { return store[idx - 1].inInterp; },
				keyOutInterpolationType(idx: number) { return store[idx - 1].outInterp; },
				setInterpolationTypeAtKey(idx: number, iT: any, oT: any) {
					store[idx - 1].inInterp = iT;
					store[idx - 1].outInterp = oT;
				},
				keyInTemporalEase(idx: number) { return store[idx - 1].inEase; },
				keyOutTemporalEase(idx: number) { return store[idx - 1].outEase; },
				setTemporalEaseAtKey(idx: number, iE: any[], oE: any[]) {
					assert.equal(iE.length, easeDims, `Expected ${easeDims} ease dims for ${matchName}, got ${iE.length}`);
					assert.equal(oE.length, easeDims, `Expected ${easeDims} ease dims for ${matchName}, got ${oE.length}`);
					store[idx - 1].inEase = iE;
					store[idx - 1].outEase = oE;
				},
				keyInSpatialTangent(idx: number) { return store[idx - 1].spatialIn; },
				keyOutSpatialTangent(idx: number) { return store[idx - 1].spatialOut; },
				setSpatialTangentsAtKey(idx: number, iS: number[], oS: number[]) {
					store[idx - 1].spatialIn = iS;
					store[idx - 1].spatialOut = oS;
				},
				keySpatialAutoBezier(idx: number) { return store[idx - 1].autoBezier; },
				setSpatialAutoBezierAtKey(idx: number, v: boolean) { store[idx - 1].autoBezier = v; },
				keySpatialContinuous(idx: number) { return store[idx - 1].continuous; },
				setSpatialContinuousAtKey(idx: number, v: boolean) { store[idx - 1].continuous = v; },
				keyRoving(idx: number) { return store[idx - 1].roving; },
				setRovingAtKey(idx: number, v: boolean) { store[idx - 1].roving = v; }
			};
		}

		const posProp = makeMockProp('ADBE Position', true, 1, posKeys);
		const scaleProp = makeMockProp('ADBE Scale', false, 3, scaleKeys);
		const boolProp = makeMockProp('ADBE Checkbox', false, 1, boolKeys);
		const colorProp = makeMockProp('ADBE Color', false, 1, colorKeys);
		const xfGroup: Record<string, any> = {
			'ADBE Position': posProp,
			'ADBE Scale': scaleProp,
			'ADBE Checkbox': boolProp,
			'ADBE Color': colorProp,
			property(n: string) { return xfGroup[n] || null; }
		};
		const mockLayer = {
			index: 1,
			name: 'Hero',
			property(n: string) { return n === 'ADBE Transform Group' ? xfGroup : null; }
		};
		class CompItemMock {
			name = 'Test';
			time = 0;
			frameDuration = 1 / 30;
			numLayers = 1;
			layer() { return mockLayer; }
		}
		const comp = new CompItemMock();
		const env = {
			CompItem: CompItemMock,
			KeyframeInterpolationType: { LINEAR: 'LINEAR', BEZIER: 'BEZIER', HOLD: 'HOLD' },
			KeyframeEase: function (this: any, speed: number, influence: number) {
				this.speed = speed;
				this.influence = influence;
			},
			app: {
				beginUndoGroup() {},
				endUndoGroup() {},
				project: { activeItem: comp, numItems: 1, item: () => comp }
			}
		};

		const batchKf = generateSetKeyframesBatch({
			layerIndex: 1,
			tracks: [
				{
					property: 'position',
					spatialLinear: true,
					keyframes: [
						{ time: 0, value: [100, 540], outEase: { speed: 0, influence: 85 } },
						{ time: 1, value: [960, 540], inEase: { speed: 0, influence: 85 } }
					]
				},
				{
					property: 'scale',
					keyframes: [
						{ time: 0, value: [0, 0, 0], outEase: { speed: 0, influence: 75 } },
						{ time: 1, value: [100, 100, 100], inEase: { speed: 0, influence: 75 } }
					]
				},
				{
					property: 'ADBE Transform Group/ADBE Checkbox',
					keyframes: [
						{ time: 0, value: true, interpolation: 'HOLD' },
						{ time: 1, value: false, interpolation: 'HOLD' }
					]
				},
				{
					property: 'ADBE Transform Group/ADBE Color',
					keyframes: [
						{ time: 0, value: { r: 1, g: 0.25, b: 0 } }
					]
				}
			]
		});
		const batchRes = vm.runInNewContext(batchKf, env);
		assert.equal(batchRes.tracksUpdated, 4);
		assert.deepEqual(Array.from(posKeys[0].spatialOut), [0, 0]);
		assert.equal(posKeys[0].autoBezier, false);
		assert.equal(boolKeys[0].value, 1);
		assert.equal(boolKeys[1].value, 0);
		assert.deepEqual(Array.from(colorKeys[0].value), [1, 0.25, 0]);

		const readRes = vm.runInNewContext(generateGetKeyframes({ layerIndex: 1, property: 'position' }), env);
		assert.equal(readRes.keyframes[0].outInterpolation, 'BEZIER');
		assert.equal(readRes.keyframes[0].outEase[0].influence, 85);
		assert.equal(readRes.keyframes[0].spatialAutoBezier, false);

		// set_property_value MUST reject animated properties instead of inserting a keyframe at comp.time
		assert.throws(
			() => vm.runInNewContext(generateSetPropertyValue({ layerIndex: 1, property: 'ADBE Transform Group/ADBE Position', value: [500, 300] }), env),
			/already has 2 keyframe/
		);

		const delRes = vm.runInNewContext(generateDeleteKeyframes({ layerIndex: 1, property: 'position', all: true }), env);
		assert.equal(delRes.removed, 2);
		assert.equal(delRes.remainingKeys, 0);

		const staticRes = vm.runInNewContext(generateSetPropertyValue({ layerIndex: 1, property: 'ADBE Transform Group/ADBE Position', value: [500, 300] }), env);
		assert.deepEqual(Array.from(staticRes.value), [500, 300]);

		const pathScript = generateCreatePath({
			vertices: [[0, 0], [200, 0]],
			closed: false,
			strokeColor: { r: 1, g: 1, b: 1 },
			strokeWidth: 6,
			lineCap: 'round',
			lineJoin: 'round',
			dashes: [20, 12],
			dashOffset: 5
		});
		assert.match(pathScript, /ADBE Vector Stroke Line Cap/);
		assert.match(pathScript, /ADBE Vector Stroke Dashes/);
		assert.match(pathScript, /ADBE Vector Stroke Offset/);
	});

	it('handles layer autoOrient enums, duplicate_layer live shifted indices, 3D center_anchor_point compensation, and FULL_* text justification', () => {
		// 1. Text justification short aliases & full constants
		assert.equal(generateJustification('FULL_LEFT'), 'ParagraphJustification.FULL_JUSTIFY_LASTLINE_LEFT');
		assert.equal(generateJustification('FULL_CENTER'), 'ParagraphJustification.FULL_JUSTIFY_LASTLINE_CENTER');
		assert.equal(generateJustification('FULL_RIGHT'), 'ParagraphJustification.FULL_JUSTIFY_LASTLINE_RIGHT');
		assert.equal(generateJustification('FULL'), 'ParagraphJustification.FULL_JUSTIFY_LASTLINE_FULL');
		assert.equal(generateJustification('FULL_JUSTIFY_LASTLINE_RIGHT'), 'ParagraphJustification.FULL_JUSTIFY_LASTLINE_RIGHT');
		assert.match(
			generateModifyTextLayer({ layerIndex: 1, justification: 'FULL_CENTER' }),
			/ParagraphJustification\.FULL_JUSTIFY_LASTLINE_CENTER/
		);

		// 2. modify_layer autoOrient camelCase schema enums
		for (const [input, expected] of [
			['off', 'NO_AUTO_ORIENT'],
			['alongPath', 'ALONG_PATH'],
			['cameraOrPointOfInterest', 'CAMERA_OR_POINT_OF_INTEREST'],
			['charactersTowardCamera', 'CHARACTERS_TOWARD_CAMERA']
		] as const) {
			const layerObj: any = { index: 1, name: 'CamTarget', autoOrient: 'UNSET', property: () => ({}) };
			class CompAO {
				numLayers = 1;
				layer() { return layerObj; }
			}
			const compAO = new CompAO();
			vm.runInNewContext(generateModifyLayer({ layerIndex: 1, autoOrient: input }), {
				CompItem: CompAO,
				AutoOrientType: {
					NO_AUTO_ORIENT: 'NO_AUTO_ORIENT',
					ALONG_PATH: 'ALONG_PATH',
					CAMERA_OR_POINT_OF_INTEREST: 'CAMERA_OR_POINT_OF_INTEREST',
					CHARACTERS_TOWARD_CAMERA: 'CHARACTERS_TOWARD_CAMERA'
				},
				app: {
					beginUndoGroup() {},
					endUndoGroup() {},
					project: { activeItem: compAO, numItems: 1, item: () => compAO }
				}
			});
			assert.equal(layerObj.autoOrient, expected);
		}

		// 3. duplicate_layer returns final post-shift indices instead of duplicate stale index 1
		const stack: any[] = [];
		function makeStackLayer(name: string): any {
			const l: any = {
				name,
				property: () => null,
				get index() { return stack.indexOf(l) + 1; },
				duplicate() {
					const copy = makeStackLayer(l.name + ' Copy');
					// AE inserts layer.duplicate() immediately above the source layer
					stack.splice(stack.indexOf(l), 0, copy);
					return copy;
				},
				moveAfter(target: any) {
					stack.splice(stack.indexOf(l), 1);
					stack.splice(stack.indexOf(target) + 1, 0, l);
				}
			};
			return l;
		}
		stack.push(makeStackLayer('Base'));
		class CompDup {
			get numLayers() { return stack.length; }
			layer(idx: number) { return stack[idx - 1]; }
		}
		const compDup = new CompDup();
		const dupOut = vm.runInNewContext(generateDuplicateLayer({ layerIndex: 1, count: 3 }), {
			CompItem: CompDup,
			app: {
				beginUndoGroup() {},
				endUndoGroup() {},
				project: { activeItem: compDup, numItems: 1, item: () => compDup }
			}
		});
		assert.equal(dupOut.copies.length, 3);
		const reportedIndices = dupOut.copies.map((c: any) => c.index);
		assert.equal(new Set(reportedIndices).size, 3, `Expected distinct final layer indices, got ${JSON.stringify(reportedIndices)}`);
		for (const c of dupOut.copies) {
			assert.equal(stack[c.index - 1].name, c.name);
		}

		// 4. 3D center_anchor_point keeps arbitrary 3D layer points stationary in parent/comp space
		const deg = Math.PI / 180;
		function rotXYZ(v: [number, number, number], ax: number, ay: number, az: number): [number, number, number] {
			const cx = Math.cos(ax * deg), sx = Math.sin(ax * deg);
			const cy = Math.cos(ay * deg), sy = Math.sin(ay * deg);
			const cz = Math.cos(az * deg), sz = Math.sin(az * deg);
			const x1 = v[0] * cz - v[1] * sz;
			const y1 = v[0] * sz + v[1] * cz;
			const z1 = v[2];
			const x2 = x1 * cy + z1 * sy;
			const y2 = y1;
			const z2 = -x1 * sy + z1 * cy;
			return [x2, y2 * cx - z2 * sx, y2 * sx + z2 * cx];
		}
		function layerToWorld(p: [number, number, number], anchor: number[], scale: number[], rx: number, ry: number, rz: number, orient: number[], pos: number[]) {
			const scaled: [number, number, number] = [
				(p[0] - anchor[0]) * (scale[0] / 100),
				(p[1] - anchor[1]) * (scale[1] / 100),
				(p[2] - (anchor[2] || 0)) * (scale[2] / 100)
			];
			const rLocal = rotXYZ(scaled, rx, ry, rz);
			const rWorld = rotXYZ(rLocal, orient[0], orient[1], orient[2]);
			return [pos[0] + rWorld[0], pos[1] + rWorld[1], pos[2] + rWorld[2]];
		}

		const makeStatic3DProp = <T>(val: T, extra: Record<string, any> = {}) => ({
			value: val,
			numKeys: 0,
			valueAtTime() { return this.value; },
			setValue(v: T) { this.value = v; },
			...extra
		});
		const anchorProp = makeStatic3DProp([10, -25, 40]);
		const pos3DProp = makeStatic3DProp([960, 540, -200], { dimensionsSeparated: false });
		const scale3DProp = makeStatic3DProp([120, 80, 150]);
		const rxProp = makeStatic3DProp(35);
		const ryProp = makeStatic3DProp(-50);
		const rzProp = makeStatic3DProp(25);
		const orientProp = makeStatic3DProp([15, -30, 40]);

		const samplePt: [number, number, number] = [180, 95, 0];
		const worldBefore = layerToWorld(
			samplePt,
			anchorProp.value,
			scale3DProp.value,
			rxProp.value,
			ryProp.value,
			rzProp.value,
			orientProp.value,
			pos3DProp.value
		);

		const xf3D: Record<string, any> = {
			'ADBE Anchor Point': anchorProp,
			'ADBE Position': pos3DProp,
			'ADBE Scale': scale3DProp,
			'ADBE Rotate X': rxProp,
			'ADBE Rotate Y': ryProp,
			'ADBE Rotate Z': rzProp,
			'ADBE Orientation': orientProp,
			property(n: string) { return xf3D[n] || null; }
		};
		const layer3D: any = {
			index: 1,
			name: 'Card3D',
			threeDLayer: true,
			autoOrient: 'NO_AUTO_ORIENT',
			sourceRectAtTime: () => ({ left: 50, top: 20, width: 300, height: 160 }),
			property(n: string) { return n === 'ADBE Transform Group' ? xf3D : null; }
		};
		class Comp3D {
			time = 0;
			numLayers = 1;
			layer() { return layer3D; }
		}
		const comp3D = new Comp3D();
		const env3D = {
			CompItem: Comp3D,
			AutoOrientType: { NO_AUTO_ORIENT: 'NO_AUTO_ORIENT' },
			app: {
				beginUndoGroup() {},
				endUndoGroup() {},
				project: { activeItem: comp3D, numItems: 1, item: () => comp3D }
			}
		};

		vm.runInNewContext(generateCenterAnchorPoint({ layerIndex: 1, alignment: 'center' }), env3D);
		const worldAfter = layerToWorld(
			samplePt,
			anchorProp.value,
			scale3DProp.value,
			rxProp.value,
			ryProp.value,
			rzProp.value,
			orientProp.value,
			pos3DProp.value
		);
		for (let axis = 0; axis < 3; axis++) {
			assert.ok(
				Math.abs(worldAfter[axis] - worldBefore[axis]) < 1e-6,
				`3D world axis ${axis} jumped from ${worldBefore[axis]} to ${worldAfter[axis]}`
			);
		}

		layer3D.autoOrient = 'CAMERA_OR_POINT_OF_INTEREST';
		assert.throws(
			() => vm.runInNewContext(generateCenterAnchorPoint({ layerIndex: 1 }), env3D),
			/Disable autoOrient on 3D layer/
		);
	});
});
