/**
 * Audio Beat, Transient Peak & RMS Loudness Analyzer
 *
 * Parses standard RIFF WAV files natively (8/16/24/32-bit PCM & 32-bit IEEE Float,
 * including WAVE_FORMAT_EXTENSIBLE and arbitrary metadata chunks) with optional
 * ffmpeg fallback for compressed media (.mp3/.mp4/.m4a/.aac/.flac).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';

export interface AudioHostMapping {
  audioPath: string;
  sourceName?: string | null;
  compId?: number;
  compName?: string;
  layerIndex?: number;
  layerName?: string | null;
  layerStartTime?: number;
  inPoint?: number;
  outPoint?: number | null;
  stretch?: number;
}

export interface DecodedMonoAudio {
  sampleRate: number;
  channels: number;
  durationSec: number;
  samples: Float32Array;
}

/**
 * Decode a RIFF WAV buffer into mono Float32 samples in [-1, 1].
 */
export function decodeWavBuffer(buf: Buffer): DecodedMonoAudio {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a valid RIFF WAVE file');
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataChunk: Buffer | null = null;

	let offset = 12;
	while (offset + 8 <= buf.length) {
		const id = buf.toString('ascii', offset, offset + 4);
		const size = buf.readUInt32LE(offset + 4);
		const bodyStart = offset + 8;

		if (id === 'data') {
			const bodyEnd = Math.min(buf.length, bodyStart + size);
			dataChunk = buf.subarray(bodyStart, bodyEnd);
			break;
		}
		if (bodyStart + size > buf.length) {
			throw new Error(`Truncated or corrupt WAV chunk "${id}" (${size} bytes)`);
		}
		if (id === 'fmt ' && size >= 16) {
			audioFormat = buf.readUInt16LE(bodyStart);
			channels = buf.readUInt16LE(bodyStart + 2);
			sampleRate = buf.readUInt32LE(bodyStart + 4);
			bitsPerSample = buf.readUInt16LE(bodyStart + 14);
			if (audioFormat === 0xfffe && size >= 26) {
				audioFormat = buf.readUInt16LE(bodyStart + 24);
			}
		}

		// JS bitwise & ~1 turns uint32 >= 0x80000000 negative and softlocks the loop like a bad bhop script
		const next = bodyStart + size + (size % 2);
		if (next <= offset) {
			throw new Error('Invalid WAV chunk size');
		}
		offset = next;
	}

  if (!dataChunk || channels < 1 || sampleRate <= 0) {
    throw new Error('WAV file missing valid fmt or data chunk');
  }
  if (audioFormat !== 1 && audioFormat !== 3) {
    throw new Error(`Unsupported WAV encoding format (${audioFormat}); expected PCM (1) or IEEE Float (3)`);
  }

  const bytesPerSample = bitsPerSample >> 3;
  if (![1, 2, 3, 4].includes(bytesPerSample)) {
    throw new Error(`Unsupported WAV bitsPerSample: ${bitsPerSample}`);
  }

  const frameSize = bytesPerSample * channels;
  const totalFrames = Math.floor(dataChunk.length / frameSize);
  const mono = new Float32Array(totalFrames);

  for (let i = 0; i < totalFrames; i++) {
    let sum = 0;
    const base = i * frameSize;
    for (let c = 0; c < channels; c++) {
      const p = base + c * bytesPerSample;
      let v = 0;
      if (audioFormat === 3 && bytesPerSample === 4) {
        v = dataChunk.readFloatLE(p);
      } else if (bytesPerSample === 1) {
        v = (dataChunk[p] - 128) / 128;
      } else if (bytesPerSample === 2) {
        v = dataChunk.readInt16LE(p) / 32768;
      } else if (bytesPerSample === 3) {
        const b0 = dataChunk[p];
        const b1 = dataChunk[p + 1];
        const b2 = dataChunk[p + 2];
        const int24 = (b0 | (b1 << 8) | (b2 << 16)) << 8 >> 8;
        v = int24 / 8388608;
      } else if (bytesPerSample === 4) {
        v = dataChunk.readInt32LE(p) / 2147483648;
      }
      sum += v;
    }
    mono[i] = sum / channels;
  }

  return {
    sampleRate,
    channels,
    durationSec: totalFrames / sampleRate,
    samples: mono
  };
}

function loadMonoAudioFromFile(filePath: string): DecodedMonoAudio {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Audio file not found: ${filePath}`);
  }
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.wav') {
    return decodeWavBuffer(fs.readFileSync(filePath));
  }

  // Fallback to ffmpeg for compressed formats (.mp3, .mp4, .m4a, .aac, .flac, .ogg)
  try {
    const pcm = execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', filePath, '-ac', '1', '-ar', '22050', '-f', 's16le', 'pipe:1'],
      { maxBuffer: 64 * 1024 * 1024 }
    );
    const totalFrames = Math.floor(pcm.length / 2);
    const samples = new Float32Array(totalFrames);
    for (let i = 0; i < totalFrames; i++) {
      samples[i] = pcm.readInt16LE(i * 2) / 32768;
    }
    return {
      sampleRate: 22050,
      channels: 1,
      durationSec: totalFrames / 22050,
      samples
    };
  } catch {
    throw new Error(
      `Unsupported compressed audio format "${ext}" without ffmpeg in PATH. Use a .wav file or install ffmpeg.`
    );
  }
}

/**
 * Analyze decoded mono audio and map detected transient/beat peaks onto After Effects composition time.
 */
export function analyzeDecodedAudio(
  decoded: DecodedMonoAudio,
  mapping: AudioHostMapping,
  options: {
    startTime?: number;
    endTime?: number;
    maxPeaks?: number;
    minPeakDistanceSec?: number;
    sensitivity?: number;
  } = {}
): {
  audioPath: string;
  sourceName: string | null;
  layerName: string | null;
  sampleRate: number;
  sourceDurationSec: number;
  analyzedWindowCompSec: [number, number];
  estimatedBpm: number | null;
  peakCount: number;
  peaks: Array<{ compTime: number; sourceTime: number; strength: number; rms: number }>;
  rmsEnvelope: Array<{ compTime: number; rms: number }>;
} {
	const rawStretch = mapping.stretch !== undefined ? mapping.stretch : 100;
	if (!Number.isFinite(rawStretch) || rawStretch === 0) {
		throw new Error('Audio layer stretch must be a non-zero finite percentage');
	}
	const stretchFactor = rawStretch / 100; // negative stretch = time-reversed layer in AE, keep the sign
	const layerStart = mapping.layerStartTime || 0;
	const naturalA = layerStart;
	const naturalB = layerStart + decoded.durationSec * stretchFactor;
	const clipMin = (mapping.inPoint !== undefined && mapping.outPoint !== null && mapping.outPoint !== undefined)
		? Math.min(mapping.inPoint, mapping.outPoint)
		: (mapping.inPoint !== undefined ? Math.min(mapping.inPoint, Math.max(naturalA, naturalB)) : Math.min(naturalA, naturalB));
	const clipMax = (mapping.inPoint !== undefined && mapping.outPoint !== null && mapping.outPoint !== undefined)
		? Math.max(mapping.inPoint, mapping.outPoint)
		: (mapping.outPoint !== null && mapping.outPoint !== undefined ? mapping.outPoint : Math.max(naturalA, naturalB));
	const minCompTime = options.startTime !== undefined ? Math.max(clipMin, options.startTime) : clipMin;
	const maxCompTime = options.endTime !== undefined ? Math.min(clipMax, options.endTime) : clipMax;

	const hopSamples = Math.max(1, Math.round(decoded.sampleRate * 0.01));
	const hopSec = hopSamples / decoded.sampleRate; // exact hop duration so 22050Hz doesn't desync over 5 minutes
	const winSamples = Math.max(hopSamples, Math.round(decoded.sampleRate * 0.025));

  // One-pole low-pass filter (~180Hz) to emphasize kick/bass transients alongside broadband transients
  const rc = 1 / (2 * Math.PI * 180);
  const dt = 1 / decoded.sampleRate;
  const alpha = dt / (rc + dt);
  const lowBand = new Float32Array(decoded.samples.length);
  let lp = 0;
  for (let i = 0; i < decoded.samples.length; i++) {
    lp += alpha * (decoded.samples[i] - lp);
    lowBand[i] = lp;
  }

  const numFrames = Math.max(1, Math.floor((decoded.samples.length - winSamples) / hopSamples) + 1);
  const rmsFull = new Float32Array(numFrames);
  const rmsLow = new Float32Array(numFrames);

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSamples;
    const end = Math.min(decoded.samples.length, start + winSamples);
    let sFull = 0;
    let sLow = 0;
    for (let i = start; i < end; i++) {
      sFull += decoded.samples[i] * decoded.samples[i];
      sLow += lowBand[i] * lowBand[i];
    }
    const len = Math.max(1, end - start);
    rmsFull[f] = Math.sqrt(sFull / len);
    rmsLow[f] = Math.sqrt(sLow / len);
  }

  // Half-wave rectified onset flux combining broadband and bass energy jumps
  const flux = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    const df = Math.max(0, rmsFull[f] - rmsFull[f - 1]);
    const dl = Math.max(0, rmsLow[f] - rmsLow[f - 1]);
    flux[f] = df + dl * 1.4;
  }

  // Estimate BPM via autocorrelation across 65..195 BPM on the onset flux
  let estimatedBpm: number | null = null;
  if (numFrames >= 250) {
    const minLag = Math.round(60 / (195 * hopSec)); // ~31 frames
    const maxLag = Math.min(numFrames >> 1, Math.round(60 / (65 * hopSec))); // ~92 frames
    let bestLag = 0;
    let bestScore = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i + lag < numFrames; i++) {
        sum += flux[i] * flux[i + lag];
      }
      const norm = sum / (numFrames - lag);
      if (norm > bestScore) {
        bestScore = norm;
        bestLag = lag;
      }
    }
    if (bestLag > 0 && bestScore > 1e-6) {
      estimatedBpm = Math.round((60 / (bestLag * hopSec)) * 10) / 10;
    }
  }

	const sensitivity = options.sensitivity !== undefined ? options.sensitivity : 1.4;
	const minDistFrames = Math.max(2, Math.round((options.minPeakDistanceSec ?? 0.18) / hopSec));
	const maxPeaks = Math.max(1, Math.min(500, options.maxPeaks ?? 40));
	const localHalfWin = Math.max(4, Math.round(0.4 / hopSec));

  const rawCandidates: Array<{ frame: number; sourceTime: number; compTime: number; score: number; rms: number }> = [];
  for (let f = 1; f < numFrames - 1; f++) {
    if (flux[f] <= flux[f - 1] || flux[f] < flux[f + 1] || flux[f] <= 1e-4) continue;
    const sourceTime = f * hopSec;
    const compTime = layerStart + sourceTime * stretchFactor;
    if (compTime < minCompTime - 1e-4 || compTime > maxCompTime + 1e-4) continue;

    const w0 = Math.max(0, f - localHalfWin);
    const w1 = Math.min(numFrames - 1, f + localHalfWin);
    let mean = 0;
    for (let j = w0; j <= w1; j++) mean += flux[j];
    mean /= (w1 - w0 + 1);
    let variance = 0;
    for (let j = w0; j <= w1; j++) {
      const d = flux[j] - mean;
      variance += d * d;
    }
    const std = Math.sqrt(variance / (w1 - w0 + 1));
    const threshold = mean + sensitivity * std;

    if (flux[f] >= threshold) {
      rawCandidates.push({
        frame: f,
        sourceTime,
        compTime,
        score: flux[f],
        rms: rmsFull[f]
      });
    }
  }

  // Greedy non-maximum suppression by score enforcing minDistFrames
  rawCandidates.sort((a, b) => b.score - a.score);
  const selected: typeof rawCandidates = [];
  for (const cand of rawCandidates) {
    if (selected.length >= maxPeaks) break;
    if (selected.some(s => Math.abs(s.frame - cand.frame) < minDistFrames)) continue;
    selected.push(cand);
  }
  selected.sort((a, b) => a.compTime - b.compTime);

  const maxScore = selected.reduce((m, p) => Math.max(m, p.score), 1e-6);
  const peaks = selected.map(p => ({
    compTime: Math.round(p.compTime * 1000) / 1000,
    sourceTime: Math.round(p.sourceTime * 1000) / 1000,
    strength: Math.round((p.score / maxScore) * 1000) / 1000,
    rms: Math.round(p.rms * 10000) / 10000
  }));

	const envPoints: Array<{ compTime: number; rms: number }> = [];
	const step = Math.max(1, Math.ceil(numFrames / 120));
	for (let f = 0; f < numFrames; f += step) {
		const st = f * hopSec;
		const ct = layerStart + st * stretchFactor;
		if (ct < minCompTime - 1e-4 || ct > maxCompTime + 1e-4) continue;
		let maxR = 0;
		for (let k = f; k < Math.min(numFrames, f + step); k++) {
			if (rmsFull[k] > maxR) maxR = rmsFull[k];
		}
		envPoints.push({
			compTime: Math.round(ct * 1000) / 1000,
			rms: Math.round(maxR * 10000) / 10000
		});
	}
	envPoints.sort((a, b) => a.compTime - b.compTime);

  return {
    audioPath: mapping.audioPath,
    sourceName: mapping.sourceName || path.basename(mapping.audioPath),
    layerName: mapping.layerName || null,
    sampleRate: decoded.sampleRate,
    sourceDurationSec: Math.round(decoded.durationSec * 1000) / 1000,
    analyzedWindowCompSec: [
      Math.round((Number.isFinite(minCompTime) ? minCompTime : 0) * 1000) / 1000,
      Math.round(maxCompTime * 1000) / 1000
    ],
    estimatedBpm,
    peakCount: peaks.length,
    peaks,
    rmsEnvelope: envPoints
  };
}

/**
 * Load an audio file resolved by After Effects (or direct path) and compute beat/transient peaks.
 */
export function analyzeAudioFile(
  mapping: AudioHostMapping,
  options: {
    startTime?: number;
    endTime?: number;
    maxPeaks?: number;
    minPeakDistanceSec?: number;
    sensitivity?: number;
  } = {}
) {
  const decoded = loadMonoAudioFromFile(mapping.audioPath);
  return analyzeDecodedAudio(decoded, mapping, options);
}
