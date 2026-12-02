import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { validatePng } from '../explorer/png.js';

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

export function inspectPng(value, { maxImageBytes, maxImagePixels }) {
  if (!(value instanceof Uint8Array)) throw new TypeError('Visual PNG must be bytes');
  if (value.byteLength > maxImageBytes) throw new RangeError('Visual image byte budget exceeded');
  const bytes = Buffer.from(value);
  const width = bytes.length >= 24 ? bytes.readUInt32BE(16) : 0;
  const height = bytes.length >= 24 ? bytes.readUInt32BE(20) : 0;
  if (bytes.subarray(0, 8).equals(SIGNATURE) && width * height > maxImagePixels) {
    throw new RangeError('Visual image pixel budget exceeded');
  }
  validatePng(bytes);
  return { bytes, width, height, ...imagePayload(bytes) };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function imagePayload(bytes) {
  const color = bytes[25];
  const channels = CHANNELS[color];
  const payloads = [];
  let transparent;
  for (let pos = 8; pos < bytes.length;) {
    const end = pos + 8 + bytes.readUInt32BE(pos);
    const kind = bytes.toString('ascii', pos + 4, pos + 8);
    if (kind === 'IDAT') payloads.push(bytes.subarray(pos + 8, end));
    if (kind === 'tRNS') {
      if (transparent || payloads.length || ![0, 2].includes(color) || end - pos - 8 !== 2 * channels) {
        throw new TypeError('Unsupported PNG transparency');
      }
      transparent = Array.from({ length: channels }, (_, i) => bytes.readUInt16BE(pos + 8 + 2 * i));
      if (transparent.some(sample => sample > 255)) throw new TypeError('Invalid PNG transparency sample');
    }
    pos = end + 4;
  }
  return { channels, payloads, transparent };
}

// Compare canonical decoded RGBA samples rather than container bytes. This
// comparator does not do ICC/gamma color management.
function rgba({ width, height, channels, payloads, transparent }) {
  const stride = width * channels + 1;
  const raw = inflateSync(Buffer.concat(payloads), { maxOutputLength: stride * height });
  const pixels = Buffer.allocUnsafe(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = y * stride;
    const filter = raw[start];
    if (filter) for (let x = 1; x < stride; x++) {
      const i = start + x;
      const left = x > channels ? raw[i - channels] : 0;
      const up = y ? raw[i - stride] : 0;
      const diagonal = x > channels && y ? raw[i - stride - channels] : 0;
      raw[i] += filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : paeth(left, up, diagonal);
    }
    for (let x = 0; x < width; x++) {
      const i = start + x * channels + 1;
      const r = raw[i], g = channels < 3 ? r : raw[i + 1], b = channels < 3 ? r : raw[i + 2];
      let alpha = channels % 2 === 0 ? raw[i + channels - 1] : 255;
      if (transparent && r === transparent[0] && (channels === 1 || g === transparent[1] && b === transparent[2])) alpha = 0;
      const j = (y * width + x) * 4;
      pixels[j] = alpha ? r : 0;
      pixels[j + 1] = alpha ? g : 0;
      pixels[j + 2] = alpha ? b : 0;
      pixels[j + 3] = alpha;
    }
  }
  return pixels;
}

function chunk(kind, payload) {
  const bytes = Buffer.allocUnsafe(12 + payload.length);
  bytes.writeUInt32BE(payload.length);
  bytes.write(kind, 4);
  payload.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}

function encodeDiff(width, height, rows) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

export function maskPixels({ masks }, width, height) {
  if (!masks.length) return undefined;
  const marked = Buffer.alloc(width * height);
  for (const mask of masks) for (let y = mask.y; y < mask.y + mask.height; y++) {
    const start = y * width + mask.x;
    marked.fill(1, start, start + mask.width);
  }
  if (!marked.includes(0)) throw new RangeError('Visual masks cannot cover all pixels');
  return marked;
}

export function comparePixels(baseline, actual, masked) {
  const { width, height } = baseline;
  const left = rgba(baseline), right = rgba(actual);
  const stride = width * 4 + 1;
  let changedPixels = 0, comparedPixels = 0;
  let minX = width, minY = height, maxX = 0, maxY = 0;
  let rows;
  for (let y = 0, n = 0; y < height; y++) for (let x = 0; x < width; x++, n++) {
    if (masked?.[n]) continue;
    comparedPixels++;
    if (left.readUInt32BE(n * 4) === right.readUInt32BE(n * 4)) continue;
    changedPixels++;
    minX = Math.min(x, minX); minY = Math.min(y, minY);
    maxX = Math.max(x, maxX); maxY = Math.max(y, maxY);
    rows ??= Buffer.alloc(stride * height);
    rows.writeUInt32BE(0xff00ffff, y * stride + x * 4 + 1);
  }
  return {
    changedPixels, comparedPixels, diffRatio: changedPixels / comparedPixels,
    bounds: changedPixels ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
    diff: rows && encodeDiff(width, height, rows),
  };
}
