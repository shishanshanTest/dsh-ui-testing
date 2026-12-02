import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdtemp, open, realpath, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, parse, resolve } from 'node:path';
import { MAX_PNG_BYTES, validatePng } from './png.js';

const MAX_OBSERVATIONS = 100;
const MAX_EDGES = MAX_OBSERVATIONS * 256;
const MAX_LABEL_LENGTH = 4096;
const MIB = 1024 * 1024;

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function textData(value, kind, limit) {
  if (typeof value !== 'string') throw new TypeError(`${kind} must be text`);
  if (Buffer.byteLength(value) > limit) throw new RangeError(`${kind} exceeds its size limit`);
  return Buffer.from(value);
}

function pngData(value) {
  if (!(value instanceof Uint8Array)) throw new TypeError('PNG must be bytes');
  if (value.byteLength > MAX_PNG_BYTES) throw new RangeError('PNG exceeds its size limit');
  const bytes = Buffer.from(value);
  validatePng(bytes);
  return bytes;
}

function graphText(value, kind) {
  if (typeof value !== 'string' || value.length > MAX_LABEL_LENGTH) throw new TypeError(`Invalid result ${kind}`);
  return value;
}

/**
 * Reserve a private run under an existing, canonical, caller-controlled directory.
 * The parent must stay under trusted filesystem control. Fixed, exclusive writes
 * retain partial files on failure. A page manifest written last is not a database
 * transaction, recovery protocol, or crash-durability guarantee.
 */
export async function createEvidenceStore(root) {
  if (typeof root !== 'string' || !isAbsolute(root) || resolve(root) !== root || root === parse(root).root) {
    throw new TypeError('Evidence root must be a canonical absolute directory');
  }
  const rootStat = await lstat(root);
  if (!rootStat.isDirectory() || (await realpath(root)) !== root) {
    throw new TypeError('Evidence root must be a canonical directory without symlinks');
  }
  const runDirectory = await mkdtemp(join(root, 'explorer-'));
  const runId = basename(runDirectory);
  const reserved = await lstat(runDirectory);
  const pageManifests = new WeakMap();
  let page = 0;
  let committed;

  async function checkRunDirectory() {
    const current = await lstat(runDirectory);
    if (!current.isDirectory() || current.dev !== reserved.dev || current.ino !== reserved.ino ||
        (await realpath(runDirectory)) !== runDirectory) {
      throw new Error('Evidence run directory no longer matches its reservation');
    }
  }

  async function write(filename, data) {
    await checkRunDirectory();
    await writeFile(join(runDirectory, filename), data, { flag: 'wx', mode: 0o600 });
  }

  // Use only internally generated names and lengths, never paths or sizes from the disk index.
  async function readExact(filename, size, kind) {
    await checkRunDirectory();
    const file = await open(join(runDirectory, filename), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size !== size) throw new Error(`Evidence ${kind} size or file type mismatch`);
      const bytes = Buffer.allocUnsafe(size + 1);
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length !== size) throw new Error(`Evidence ${kind} size mismatch`);
      return bytes.subarray(0, length);
    } finally {
      await file.close();
    }
  }

  async function checkPagePng({ filename, manifestBytes, png }) {
    const manifest = await readExact(filename, manifestBytes.length, 'page manifest');
    if (!manifest.equals(manifestBytes)) throw new Error('Evidence page manifest content mismatch');
    const screenshot = await readExact(png.filename, png.sizeBytes, 'PNG');
    if (sha256(screenshot) !== png.sha256) throw new Error('Evidence PNG SHA-256 mismatch');
    validatePng(screenshot);
  }

  async function verifyPngEvidence() {
    if (!committed) throw new Error('No committed evidence result index to verify');
    const index = await readExact('result.json', committed.indexBytes.length, 'result index');
    if (!index.equals(committed.indexBytes)) throw new Error('Evidence result index content mismatch');
    for (const manifest of committed.manifests) await checkPagePng(manifest);
  }

  async function writeObservation({ dom, accessibility, controls, png }) {
    if (page >= MAX_OBSERVATIONS) throw new RangeError('Evidence run observation limit exceeded');
    const files = [
      ['dom', 'dom.txt', 'text/plain', textData(dom, 'DOM', 2 * MIB)],
      ['accessibility', 'accessibility.json', 'application/json', textData(JSON.stringify(accessibility), 'Accessibility JSON', MIB)],
      ['controls', 'controls.json', 'application/json', textData(JSON.stringify(controls), 'Controls JSON', MIB)],
      ['png', 'screenshot.png', 'image/png', pngData(png)],
    ];
    const prefix = `page-${String(++page).padStart(4, '0')}`;
    const artifacts = [];
    for (const [kind, suffix, mediaType, bytes] of files) {
      const filename = `${prefix}-${suffix}`;
      const bytesHash = sha256(bytes);
      await write(filename, bytes);
      artifacts.push({ kind, filename, mediaType, sha256: bytesHash, sizeBytes: bytes.length });
    }
    const filename = `${prefix}-manifest.json`;
    const manifestBytes = Buffer.from(JSON.stringify({ schemaVersion: 1, artifacts }));
    await write(filename, manifestBytes);
    pageManifests.set(artifacts, { filename, manifestBytes, png: { ...artifacts[3] } });
    return artifacts;
  }

  async function writeResult({ pages, edges }) {
    if (!Array.isArray(pages) || pages.length > MAX_OBSERVATIONS || !Array.isArray(edges) || edges.length > MAX_EDGES) {
      throw new RangeError('Result graph exceeds its size limit');
    }
    // Account for UTF-8 JSON size incrementally before allocating the final graph string.
    let size = 0;
    const bound = entry => {
      size += Buffer.byteLength(JSON.stringify(entry)) + 1;
      if (size > 8 * MIB) throw new RangeError('Result graph exceeds its size limit');
      return entry;
    };
    const manifests = [];
    const result = {
      schemaVersion: 1,
      pages: pages.map(({ url, title, stateHash, artifacts }) => {
        const manifest = pageManifests.get(artifacts);
        if (!manifest || typeof stateHash !== 'string' || !/^[a-f\d]{64}$/.test(stateHash)) {
          throw new TypeError('Invalid result page evidence or state hash');
        }
        manifests.push(manifest);
        return bound({ url: graphText(url, 'URL'), title: graphText(title, 'title'), stateHash, evidenceManifest: manifest.filename });
      }),
      edges: edges.map(({ from, to }) => bound({ from: graphText(from, 'edge URL'), to: graphText(to, 'edge URL') })),
    };
    for (const manifest of manifests) await checkPagePng(manifest);
    const indexBytes = Buffer.from(JSON.stringify(result));
    await write('result.json', indexBytes);
    committed = { indexBytes, manifests };
  }

  return { runId, runDirectory, writeObservation, writeResult, verifyPngEvidence };
}
