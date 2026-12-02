import { crc32, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
export const MAX_PNG_BYTES = 8 * 1024 * 1024;
const MAX_SCANLINE_BYTES = 16 * 1024 * 1024;
const MAX_DIMENSION = 4096;
const MAX_CHUNKS = 4096;
const CHANNELS = [1, 0, 3, 0, 2, 0, 4];

export function validatePng(bytes) {
  if (bytes.length > MAX_PNG_BYTES) throw new RangeError('PNG exceeds its size limit');
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(SIGNATURE) ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR') {
    throw new TypeError('Invalid PNG header');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || width > MAX_DIMENSION || height > MAX_DIMENSION) {
    throw new RangeError('PNG dimensions exceed the supported bounds');
  }
  const channels = CHANNELS[bytes[25]];
  if (bytes[24] !== 8 || !channels || bytes[26] || bytes[27] || bytes[28]) {
    throw new TypeError('Unsupported PNG encoding');
  }
  const stride = width * channels + 1;
  const expected = stride * height;
  if (expected > MAX_SCANLINE_BYTES) throw new RangeError('PNG decoded scanlines exceed their size limit');

  let dataEnded = false;
  let sawData = false;
  let sawPalette = false;
  const payloads = [];
  let payloadSize = 0;
  for (let offset = 8, chunks = 0; offset + 12 <= bytes.length && chunks < MAX_CHUNKS; chunks++) {
    const size = bytes.readUInt32BE(offset);
    const end = offset + 8 + size;
    if (end + 4 > bytes.length || crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)) break;
    const kind = bytes.toString('latin1', offset + 4, offset + 8);
    if (!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(kind)) break;
    if (kind === 'IDAT') {
      if (dataEnded) break;
      sawData = true;
      if (size) {
        payloads.push(bytes.subarray(offset + 8, end));
        payloadSize += size;
      }
    } else {
      if (sawData) dataEnded = true;
      if (kind === 'IHDR') {
        if (offset !== 8) break;
      } else if (kind === 'PLTE') {
        if (sawData || sawPalette || (channels !== 3 && channels !== 4) || !size || size > 768 || size % 3) break;
        sawPalette = true;
      } else if (kind === 'IEND') {
        if (!payloadSize || size || end + 4 !== bytes.length) break;
        const compressed = Buffer.concat(payloads, payloadSize);
        let decoded;
        try {
          decoded = inflateSync(compressed, { info: true, maxOutputLength: expected });
        } catch (cause) {
          throw new TypeError('Invalid PNG compressed scanlines', { cause });
        }
        if (decoded.engine.bytesWritten !== payloadSize || decoded.buffer.length !== expected) {
          throw new TypeError('Invalid PNG scanline size or trailing compressed bytes');
        }
        for (let row = 0; row < expected; row += stride) {
          if (decoded.buffer[row] > 4) throw new TypeError('Invalid PNG scanline filter');
        }
        return;
      } else if (/^[A-Z]/.test(kind) || ['acTL', 'fcTL', 'fdAT'].includes(kind)) {
        break;
      }
    }
    offset = end + 4;
  }
  throw new TypeError('Invalid PNG chunks or CRC');
}
