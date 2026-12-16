/**
 * Zero-dependency PNG Decoder, Grid Stitcher, HUD Label Renderer & PNG Encoder
 *
 * Stitches frames rendered by After Effects' saveFrameToPng() into a single
 * contact-sheet PNG image with burnt-in timestamp & frame-number badges.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

export interface DecodedRgbaImage {
  width: number;
  height: number;
  data: Uint8Array; // width * height * 4 (RGBA)
}

export interface RenderedFrameEntry {
  index: number;
  time: number;
  frame: number;
  path: string;
}

export interface ContactSheetHostResult {
  compId: number;
  compName: string;
  compWidth: number;
  compHeight: number;
  frameRate: number;
  outputDir: string;
  frames: RenderedFrameEntry[];
}

const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Precomputed IEEE 802.3 CRC32 lookup table
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode a non-interlaced 8-bit or 16-bit PNG (Grayscale, RGB, Indexed, Gray+Alpha, or RGBA) into 8-bit RGBA.
 */
export function decodePng(buf: Buffer): DecodedRgbaImage {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let interlace = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idatChunks: Buffer[] = [];

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buf.length) break;
    const chunk = buf.subarray(dataStart, dataEnd);

    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8];
      colorType = chunk[9];
      interlace = chunk[12];
    } else if (type === 'PLTE') {
      palette = chunk;
    } else if (type === 'tRNS') {
      trns = chunk;
    } else if (type === 'IDAT') {
      idatChunks.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0) {
    throw new Error('Invalid PNG dimensions');
  }
  if (interlace !== 0) {
    throw new Error('Interlaced PNG is not supported');
  }
  if (bitDepth !== 8 && bitDepth !== 16) {
    throw new Error(`Unsupported PNG bit depth: ${bitDepth}`);
  }

  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const bytesPerSample = bitDepth === 16 ? 2 : 1;
  const bpp = channels * bytesPerSample;
  const rowBytes = width * bpp;

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  if (inflated.length < height * (1 + rowBytes)) {
    throw new Error('Truncated PNG IDAT stream');
  }

  const rgba = new Uint8Array(width * height * 4);
  const prevRow = new Uint8Array(rowBytes);
  const curRow = new Uint8Array(rowBytes);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + rowBytes);
    const filter = inflated[rowStart];
    const src = rowStart + 1;

    for (let i = 0; i < rowBytes; i++) {
      const raw = inflated[src + i];
      const a = i >= bpp ? curRow[i - bpp] : 0;
      const b = y > 0 ? prevRow[i] : 0;
      const c = (y > 0 && i >= bpp) ? prevRow[i - bpp] : 0;
      switch (filter) {
        case 0: curRow[i] = raw; break;
        case 1: curRow[i] = (raw + a) & 0xff; break;
        case 2: curRow[i] = (raw + b) & 0xff; break;
        case 3: curRow[i] = (raw + ((a + b) >> 1)) & 0xff; break;
        case 4: curRow[i] = (raw + paethPredictor(a, b, c)) & 0xff; break;
        default: throw new Error(`Unknown PNG filter type: ${filter}`);
      }
    }

    // Unpack scanline into 8-bit RGBA (taking high byte for 16-bit samples)
    const dstRow = y * width * 4;
    for (let x = 0; x < width; x++) {
      const px = x * bpp;
      const dst = dstRow + x * 4;
      if (colorType === 6) {
        rgba[dst] = curRow[px];
        rgba[dst + 1] = curRow[px + bytesPerSample];
        rgba[dst + 2] = curRow[px + 2 * bytesPerSample];
        rgba[dst + 3] = curRow[px + 3 * bytesPerSample];
      } else if (colorType === 2) {
        rgba[dst] = curRow[px];
        rgba[dst + 1] = curRow[px + bytesPerSample];
        rgba[dst + 2] = curRow[px + 2 * bytesPerSample];
        rgba[dst + 3] = 255;
      } else if (colorType === 4) {
        const g = curRow[px];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = curRow[px + bytesPerSample];
      } else if (colorType === 0) {
        const g = curRow[px];
        rgba[dst] = g;
        rgba[dst + 1] = g;
        rgba[dst + 2] = g;
        rgba[dst + 3] = 255;
      } else if (colorType === 3 && palette) {
        const idx = curRow[px];
        rgba[dst] = palette[idx * 3] ?? 0;
        rgba[dst + 1] = palette[idx * 3 + 1] ?? 0;
        rgba[dst + 2] = palette[idx * 3 + 2] ?? 0;
        rgba[dst + 3] = (trns && idx < trns.length) ? trns[idx] : 255;
      }
    }

    prevRow.set(curRow);
  }

  return { width, height, data: rgba };
}

function makeChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 4, 'ascii');
  data.copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + data.length));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

/**
 * Encode an 8-bit RGBA image buffer into a valid PNG Buffer.
 */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowStride = width * 4;
  const raw = Buffer.alloc(height * (1 + rowStride));
  for (let y = 0; y < height; y++) {
    const dst = y * (1 + rowStride);
    raw[dst] = 0; // Filter 0 (None)
    Buffer.from(rgba.buffer, rgba.byteOffset + y * rowStride, rowStride).copy(raw, dst + 1);
  }

  const compressed = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

// Compact 5x7 bitmap font for HUD timestamps (#0-9 . s f : ( ) - space)
const FONT_5X7: Record<string, number[]> = {
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  '6': [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  ':': [0x00, 0x0c, 0x0c, 0x00, 0x0c, 0x0c, 0x00],
  '#': [0x0a, 0x1f, 0x0a, 0x0a, 0x1f, 0x0a, 0x00],
  's': [0x00, 0x00, 0x0f, 0x10, 0x0e, 0x01, 0x1e],
  'f': [0x06, 0x08, 0x1e, 0x08, 0x08, 0x08, 0x08],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]
};

function drawHudBadge(
  canvas: Uint8Array,
  canvasWidth: number,
  canvasHeight: number,
  x0: number,
  y0: number,
  text: string,
  scale = 2
): void {
  const charAdvance = 6 * scale;
  const textW = text.length * charAdvance - scale;
  const textH = 7 * scale;
  const padX = 5 * scale;
  const padY = 3 * scale;
  const boxW = textW + padX * 2;
  const boxH = textH + padY * 2;

  // Semi-transparent dark badge background
  for (let by = 0; by < boxH; by++) {
    const py = y0 + by;
    if (py < 0 || py >= canvasHeight) continue;
    for (let bx = 0; bx < boxW; bx++) {
      const px = x0 + bx;
      if (px < 0 || px >= canvasWidth) continue;
      const idx = (py * canvasWidth + px) * 4;
      canvas[idx] = Math.round(canvas[idx] * 0.25);
      canvas[idx + 1] = Math.round(canvas[idx + 1] * 0.25);
      canvas[idx + 2] = Math.round(canvas[idx + 2] * 0.25);
      canvas[idx + 3] = 255;
    }
  }

  // Render crisp white glyphs
  for (let ci = 0; ci < text.length; ci++) {
    const glyph = FONT_5X7[text[ci]] || FONT_5X7[' '];
    const gx0 = x0 + padX + ci * charAdvance;
    const gy0 = y0 + padY;
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if ((bits & (1 << (4 - col))) === 0) continue;
        for (let sy = 0; sy < scale; sy++) {
          const py = gy0 + row * scale + sy;
          if (py < 0 || py >= canvasHeight) continue;
          for (let sx = 0; sx < scale; sx++) {
            const px = gx0 + col * scale + sx;
            if (px < 0 || px >= canvasWidth) continue;
            const idx = (py * canvasWidth + px) * 4;
            canvas[idx] = 255;
            canvas[idx + 1] = 248;
            canvas[idx + 2] = 210;
            canvas[idx + 3] = 255;
          }
        }
      }
    }
  }
}

function blitDownscaled(
  src: DecodedRgbaImage,
  dst: Uint8Array,
  dstWidth: number,
  tileX: number,
  tileY: number,
  tileW: number,
  tileH: number
): void {
  const xRatio = src.width / tileW;
  const yRatio = src.height / tileH;
  for (let ty = 0; ty < tileH; ty++) {
    const sy0 = Math.floor(ty * yRatio);
    const sy1 = Math.min(src.height, Math.max(sy0 + 1, Math.floor((ty + 1) * yRatio)));
    for (let tx = 0; tx < tileW; tx++) {
      const sx0 = Math.floor(tx * xRatio);
      const sx1 = Math.min(src.width, Math.max(sx0 + 1, Math.floor((tx + 1) * xRatio)));
      let rSum = 0, gSum = 0, bSum = 0, count = 0;
      const stepY = Math.max(1, Math.floor((sy1 - sy0) / 2));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 2));
      for (let sy = sy0; sy < sy1; sy += stepY) {
        for (let sx = sx0; sx < sx1; sx += stepX) {
          const si = (sy * src.width + sx) * 4;
          const a = src.data[si + 3] / 255;
          // Composite translucent pixels over subtle dark matte (#1c1c22)
          rSum += src.data[si] * a + 28 * (1 - a);
          gSum += src.data[si + 1] * a + 28 * (1 - a);
          bSum += src.data[si + 2] * a + 34 * (1 - a);
          count++;
        }
      }
      const di = ((tileY + ty) * dstWidth + (tileX + tx)) * 4;
      dst[di] = Math.round(rSum / count);
      dst[di + 1] = Math.round(gSum / count);
      dst[di + 2] = Math.round(bSum / count);
      dst[di + 3] = 255;
    }
  }
}

/**
 * Stitch rendered frame PNGs into a single contact-sheet PNG and clean up temp frame files.
 */
export function buildContactSheetPng(
  hostData: ContactSheetHostResult,
  options: {
    columns?: number;
    tileWidth?: number;
    fileName?: string;
    keepFrames?: boolean;
  } = {}
): {
  compId: number;
  compName: string;
  contactSheetPath: string;
  width: number;
  height: number;
  columns: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  bytes: number;
  frames: Array<{ index: number; time: number; frame: number }>;
} {
  if (!hostData.frames || hostData.frames.length === 0) {
    throw new Error('No frames returned from After Effects for contact sheet');
  }

	const MAX_TILE_DIM = 1920;
	const MAX_SHEET_PIXELS = 16_777_216; // 16MP (64MB RGBA) budget so a 100x4000 comp doesn't OOM V8
	const columns = Math.max(1, Math.min(hostData.frames.length, Math.round(options.columns || 3)));
	const rows = Math.ceil(hostData.frames.length / columns);
	const aspect = (hostData.compWidth > 0 && hostData.compHeight > 0)
		? (hostData.compHeight / hostData.compWidth)
		: (9 / 16);

	let tileWidth = Math.max(120, Math.min(MAX_TILE_DIM, Math.round(options.tileWidth || 480)));
	let tileHeight = Math.max(32, Math.round(tileWidth * aspect));
	if (tileHeight > MAX_TILE_DIM) {
		const down = MAX_TILE_DIM / tileHeight;
		tileHeight = MAX_TILE_DIM;
		tileWidth = Math.max(32, Math.round(tileWidth * down));
	}

	const gap = 8;
	let sheetWidth = columns * tileWidth + (columns + 1) * gap;
	let sheetHeight = rows * tileHeight + (rows + 1) * gap;
	if (sheetWidth * sheetHeight > MAX_SHEET_PIXELS) {
		const fit = Math.sqrt(MAX_SHEET_PIXELS / (sheetWidth * sheetHeight));
		tileWidth = Math.max(24, Math.floor(tileWidth * fit));
		tileHeight = Math.max(24, Math.floor(tileHeight * fit));
		sheetWidth = columns * tileWidth + (columns + 1) * gap;
		sheetHeight = rows * tileHeight + (rows + 1) * gap;
	}
	const canvas = new Uint8Array(sheetWidth * sheetHeight * 4);

  // Fill dark neutral background (#121216)
  for (let i = 0; i < canvas.length; i += 4) {
    canvas[i] = 18;
    canvas[i + 1] = 18;
    canvas[i + 2] = 22;
    canvas[i + 3] = 255;
  }

  try {
    for (let i = 0; i < hostData.frames.length; i++) {
      const f = hostData.frames[i];
      const col = i % columns;
      const row = Math.floor(i / columns);
      const tx = gap + col * (tileWidth + gap);
      const ty = gap + row * (tileHeight + gap);

      const pngBuf = fs.readFileSync(f.path);
      const decoded = decodePng(pngBuf);
      blitDownscaled(decoded, canvas, sheetWidth, tx, ty, tileWidth, tileHeight);

      const label = `#${i + 1} ${f.time.toFixed(2)}s (f${f.frame})`;
      const hudScale = tileWidth >= 360 ? 2 : 1;
      drawHudBadge(canvas, sheetWidth, sheetHeight, tx + 6, ty + 6, label, hudScale);
    }
  } finally {
    if (!options.keepFrames) {
      for (const f of hostData.frames) {
        try {
          if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
        } catch {
          // Ignore temp cleanup errors
        }
      }
    }
  }

  const safeComp = String(hostData.compName || 'comp').replace(/[^A-Za-z0-9_-]+/g, '_');
  let outName: string;
  if (options.fileName) {
    const base = path.basename(options.fileName).replace(/[^A-Za-z0-9_.-]+/g, '_');
    outName = base.toLowerCase().endsWith('.png') ? base : `${base}.png`;
  } else {
    outName = `${safeComp}_contact_sheet_${Date.now()}.png`;
  }

  const outPath = path.join(hostData.outputDir, outName);
  const encoded = encodePng(sheetWidth, sheetHeight, canvas);
  fs.writeFileSync(outPath, encoded);

  return {
    compId: hostData.compId,
    compName: hostData.compName,
    contactSheetPath: outPath,
    width: sheetWidth,
    height: sheetHeight,
    columns,
    rows,
    tileWidth,
    tileHeight,
    bytes: encoded.length,
    frames: hostData.frames.map(f => ({ index: f.index, time: f.time, frame: f.frame }))
  };
}
