import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, realpath, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, parse, resolve } from 'node:path';
import { createEvidenceStore } from '../explorer/evidence.js';
import { MAX_PNG_BYTES, validatePng } from '../explorer/png.js';

const MAX_RECORD_BYTES = 16 * 1024;
const RECORD = 'visual.json';
const APPROVAL = 'approval.json';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const own = stat => !(stat.mode & 0o077) && (process.geteuid === undefined || stat.uid === process.geteuid());
const slotPattern = /^(baseline|comparison)-(\d{4})$/;
const artifactPattern = /^page-000[12]-screenshot\.png$/;
const requiredRefKeys = ['projectId', 'entry', 'runId', 'filename', 'mediaType', 'kind', 'sizeBytes', 'sha256'];

async function canonicalDirectory(path, isPrivate = false) {
  const stat = await lstat(path);
  if (!stat.isDirectory() || await realpath(path) !== path) throw new TypeError('Visual path must be a canonical directory without symlinks');
  if (isPrivate && !own(stat)) throw new TypeError('Visual storage directory must be private');
  return stat;
}

async function readBounded(path, maxBytes) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !own(stat)) throw new TypeError('Visual evidence or record must be a private regular file');
    if (stat.size < 1 || stat.size > maxBytes) throw new RangeError('Visual evidence or record exceeds byte budget');
    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== stat.size) throw new Error('Visual evidence or record size mismatch');
    return bytes.subarray(0, length);
  } finally {
    await file.close();
  }
}

// Hard-link the finished private file into place atomically, without replacing an
// existing record. Failed writes can leave reserved slots; they never get reused.
async function publish(path, name, record) {
  const bytes = Buffer.from(JSON.stringify(record));
  if (bytes.length > MAX_RECORD_BYTES) throw new RangeError('Visual record exceeds byte budget');
  const temporary = join(path, `pending-${randomUUID()}.json`);
  await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
  try {
    await link(temporary, join(path, name));
  } finally {
    await unlink(temporary);
  }
}

async function readRecord(path) {
  try {
    return JSON.parse((await readBounded(path, MAX_RECORD_BYTES)).toString('utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function verifyRef(ref, projectId) {
  if (!ref || ref.projectId !== projectId || typeof ref.entry !== 'string' || !slotPattern.test(ref.entry) ||
      typeof ref.runId !== 'string' || !/^explorer-[a-zA-Z0-9]{6}$/.test(ref.runId) ||
      typeof ref.filename !== 'string' || !artifactPattern.test(ref.filename) ||
      ref.mediaType !== 'image/png' || ref.kind !== 'png' || !Number.isSafeInteger(ref.sizeBytes) ||
      ref.sizeBytes < 1 || ref.sizeBytes > MAX_PNG_BYTES || typeof ref.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(ref.sha256)) {
    throw new TypeError('Invalid Visual evidence reference');
  }
  return Object.fromEntries(requiredRefKeys.map(key => [key, ref[key]]));
}

export async function openVisualFiles(root, projectId) {
  if (typeof root !== 'string' || !isAbsolute(root) || resolve(root) !== root || root === parse(root).root) {
    throw new TypeError('Visual root must be a canonical absolute directory');
  }
  await canonicalDirectory(root);
  const projectDir = join(root, `visual-${sha256(projectId)}`);
  await mkdir(projectDir, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
  const reserved = await canonicalDirectory(projectDir, true);

  async function checkProject() {
    const current = await canonicalDirectory(projectDir, true);
    if (current.dev !== reserved.dev || current.ino !== reserved.ino) throw new Error('Visual project directory no longer matches its reservation');
  }

  async function entryDirectory(entry) {
    await checkProject();
    const path = join(projectDir, entry);
    await canonicalDirectory(path, true);
    return path;
  }

  async function entries(kind) {
    await checkProject();
    return (await readdir(projectDir)).filter(file => slotPattern.exec(file)?.[1] === kind).sort();
  }

  async function reserve(kind, maximum) {
    const existing = await entries(kind);
    let version = existing.length ? Number(existing.at(-1).slice(-4)) + 1 : 1;
    for (; version <= maximum; version++) {
      const entry = `${kind}-${String(version).padStart(4, '0')}`;
      await checkProject();
      try {
        await mkdir(join(projectDir, entry), { mode: 0o700 });
        return { entry, version };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    throw new RangeError(`Visual ${kind} budget exceeded`);
  }

  async function writeEvidence(entry, images) {
    const evidence = await createEvidenceStore(await entryDirectory(entry));
    const refs = [];
    const pages = [];
    for (const png of images) {
      const artifacts = await evidence.writeObservation({ dom: '', accessibility: {}, controls: [], png });
      const artifact = artifacts.find(item => item.kind === 'png');
      refs.push({ projectId, entry, runId: evidence.runId, ...artifact });
      pages.push({ url: '', title: '', stateHash: artifact.sha256, artifacts });
    }
    await evidence.writeResult({ pages, edges: [] });
    return refs;
  }

  async function readEvidence(ref) {
    const expected = verifyRef(ref, projectId);
    const path = await entryDirectory(expected.entry);
    const record = await readRecord(join(path, RECORD));
    const refs = [record?.imageRef, record?.actualImageRef, record?.diffImageRef];
    if (!refs.some(item => item && requiredRefKeys.every(key => item[key] === expected[key]))) {
      throw new Error('Unknown Visual evidence reference');
    }
    const runDir = join(path, expected.runId);
    await canonicalDirectory(runDir, true);
    const bytes = await readBounded(join(runDir, expected.filename), expected.sizeBytes);
    if (bytes.length !== expected.sizeBytes) throw new Error('Visual evidence size mismatch');
    if (sha256(bytes) !== expected.sha256) throw new Error('Visual evidence SHA-256 mismatch');
    validatePng(bytes);
    return bytes;
  }

  return {
    entries, reserve, writeEvidence, readEvidence,
    async read(entry) { return readRecord(join(await entryDirectory(entry), RECORD)); },
    async commit(entry, record) { await publish(await entryDirectory(entry), RECORD, record); },
    async readApproval(entry) { return readRecord(join(await entryDirectory(entry), APPROVAL)); },
    async approve(entry, approval) { await publish(await entryDirectory(entry), APPROVAL, approval); },
  };
}
