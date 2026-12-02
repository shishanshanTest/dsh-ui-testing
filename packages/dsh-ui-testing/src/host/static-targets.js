import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { request } from 'node:http';
import { createConnection } from 'node:net';
import { isAbsolute, join, resolve } from 'node:path';

const MAX_TARGETS = 16;
const MAX_PAGES = 16;
const PAGE_BYTES = 128 * 1024;
const SNAPSHOT_BYTES = 512 * 1024;
const RESPONSE_MS = 2_000;
const SNAPSHOT_MS = 4_000;
const PATHNAME = /^\/(?:[a-z0-9-]{1,80}(?:\.html)?)?$/;
const HTML_URL = /^html:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(\/.*)$/;
const HTTP_URL = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})(\/.*)$/;
const BASENAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,122}\.html$/;
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const STAT = { bigint: true };

const invalidConfig = () => new TypeError('Invalid static target configuration');
const unsafeFile = () => new Error('Static HTML source is unsafe, oversized, or changed');
const invalidResponse = () => new Error('Invalid static HTTP fixture response');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sameNode = (a, b) => a.dev === b.dev && a.ino === b.ino;
const sameVersion = (a, b) => sameNode(a, b) && a.size === b.size && a.mode === b.mode &&
  a.uid === b.uid && a.nlink === b.nlink && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
const validPath = path => typeof path === 'string' && PATHNAME.test(path);

function record(object) {
  if (object === null || typeof object !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(object))) throw invalidConfig();
  const keys = Reflect.ownKeys(object);
  if (keys.some(key => typeof key !== 'string')) throw invalidConfig();
  return keys;
}

function value(object, key) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw invalidConfig();
  return descriptor.value;
}

function list(items, max) {
  if (!Array.isArray(items) || items.length > max || Reflect.ownKeys(items).length !== items.length + 1) throw invalidConfig();
  return Array.from({ length: items.length }, (_, index) => value(items, index));
}

function parseTarget(entry) {
  if (record(entry).length !== 2) throw invalidConfig();
  const url = value(entry, 'url'), configured = value(entry, 'pages');
  if (typeof url !== 'string' || url.length > 200) throw invalidConfig();
  const html = HTML_URL.exec(url), http = HTTP_URL.exec(url);
  const port = Number(http?.[1]);
  const pathname = html?.[1] ?? http?.[2];
  if (!validPath(pathname) || (!html && (port < 1024 || port > 65535))) throw invalidConfig();
  const routes = new Map();
  if (html) {
    const paths = record(configured);
    if (paths.length > MAX_PAGES) throw invalidConfig();
    for (const path of paths) {
      const filename = value(configured, path);
      if (!validPath(path) || typeof filename !== 'string' || !BASENAME.test(filename)) throw invalidConfig();
      routes.set(path, filename);
    }
  } else {
    for (const path of list(configured, MAX_PAGES)) {
      if (!validPath(path) || routes.has(path)) throw invalidConfig();
      routes.set(path, null);
    }
  }
  if (!routes.has(pathname)) throw invalidConfig();
  return { url, port: html ? null : port, pathname, routes };
}

function checkDirectory(stat, canonical, path, expected) {
  if (!stat.isDirectory() || stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o7777n) !== 0o700n ||
      canonical !== path || (expected && !sameNode(expected, stat))) throw unsafeFile();
  return stat;
}

function pinDirectories(dataRoot) {
  if (typeof dataRoot !== 'string' || !isAbsolute(dataRoot) || resolve(dataRoot) !== dataRoot) throw invalidConfig();
  const directory = join(dataRoot, 'targets');
  const root = checkDirectory(lstatSync(dataRoot, STAT), realpathSync(dataRoot), dataRoot);
  const target = checkDirectory(lstatSync(directory, STAT), realpathSync(directory), directory);
  return {
    directory,
    checkSync() {
      checkDirectory(lstatSync(dataRoot, STAT), realpathSync(dataRoot), dataRoot, root);
      checkDirectory(lstatSync(directory, STAT), realpathSync(directory), directory, target);
    },
    async check() {
      checkDirectory(await lstat(dataRoot, STAT), await realpath(dataRoot), dataRoot, root);
      checkDirectory(await lstat(directory, STAT), await realpath(directory), directory, target);
    },
  };
}

function fileSize(stat, maxBytes) {
  if (!stat.isFile() || stat.uid !== BigInt(process.getuid()) || (stat.mode & 0o022n) ||
      stat.nlink !== 1n || stat.size < 0n || stat.size > BigInt(maxBytes)) throw unsafeFile();
  return Number(stat.size);
}

// Read at most declared size + one byte. Pin a digest at Host admission and
// require the verified descriptor and pathname to agree before and after reads.
function pinFile(source, filename, maxBytes) {
  const path = join(source.directory, filename);
  source.checkSync();
  const listed = lstatSync(path, STAT);
  const size = fileSize(listed, maxBytes);
  const fd = openSync(path, OPEN_FLAGS);
  try {
    source.checkSync();
    if (!sameVersion(listed, fstatSync(fd, STAT))) throw unsafeFile();
    const buffer = Buffer.allocUnsafe(size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = readSync(fd, buffer, offset, buffer.length - offset, offset);
      if (!count) break;
      offset += count;
    }
    source.checkSync();
    if (offset !== size || !sameVersion(listed, fstatSync(fd, STAT)) || !sameVersion(listed, lstatSync(path, STAT))) throw unsafeFile();
    return { path, size, stat: listed, sha256: digest(buffer.subarray(0, size)) };
  } finally { closeSync(fd); }
}

async function readPinned(source, target, maxBytes, signal) {
  await source.check();
  signal.throwIfAborted();
  const listed = await lstat(target.path, STAT);
  const size = fileSize(listed, maxBytes);
  if (size !== target.size || !sameNode(listed, target.stat)) throw unsafeFile();
  signal.throwIfAborted();
  const file = await open(target.path, OPEN_FLAGS);
  try {
    await source.check();
    if (!sameVersion(listed, await file.stat(STAT))) throw unsafeFile();
    const buffer = Buffer.allocUnsafe(size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    await source.check();
    if (offset !== size || !sameVersion(listed, await file.stat(STAT)) ||
        !sameVersion(listed, await lstat(target.path, STAT))) throw unsafeFile();
    const bytes = buffer.subarray(0, size);
    if (digest(bytes) !== target.sha256) throw unsafeFile();
    return bytes;
  } finally { await file.close(); }
}

function approvedResponse(response, maxBytes) {
  const headers = response.headersDistinct;
  const [type] = headers['content-type'] ?? [];
  const [encoding] = headers['content-encoding'] ?? [];
  const [transfer] = headers['transfer-encoding'] ?? [];
  const [length] = headers['content-length'] ?? [];
  if (response.statusCode !== 200 || headers['x-ui-testing-target']?.length !== 1 ||
      headers['x-ui-testing-target'][0] !== 'static-v1' || headers['content-type']?.length !== 1 ||
      type.includes(',') || type.split(';', 1)[0].trim().toLowerCase() !== 'text/html' ||
      (encoding !== undefined && (headers['content-encoding'].length !== 1 || encoding.toLowerCase() !== 'identity')) ||
      (transfer !== undefined && (headers['transfer-encoding'].length !== 1 || transfer.toLowerCase() !== 'chunked')) ||
      headers['set-cookie'] || headers['set-cookie2'] || headers.location || headers.trailer ||
      (length !== undefined && (headers['content-length'].length !== 1 || !/^\d+$/.test(length) || Number(length) > maxBytes))) {
    throw invalidResponse();
  }
  return length === undefined ? undefined : Number(length);
}

async function requestPage(port, path, maxBytes, snapshotSignal) {
  const signal = AbortSignal.any([snapshotSignal, AbortSignal.timeout(RESPONSE_MS)]);
  signal.throwIfAborted();
  let response;
  try {
    response = await new Promise((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1', port, method: 'GET', path, signal, maxHeaderSize: 8 * 1024,
        headers: { Accept: 'text/html', 'Accept-Encoding': 'identity', Connection: 'close' },
        // No global agent, pooling, DNS lookup, or environment proxy settings.
        createConnection: () => createConnection({ host: '127.0.0.1', port, family: 4 }),
      }, resolve);
      // Retain all fields for policy checks; maxHeaderSize still bounds them.
      req.maxHeadersCount = 0;
      req.once('error', reject);
      req.once('close', () => reject(invalidResponse()));
      req.end();
    });
    const expected = approvedResponse(response, maxBytes);
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      signal.throwIfAborted();
      size += chunk.length;
      if (size > maxBytes) throw invalidResponse();
      chunks.push(chunk);
    }
    if (!response.complete || response.rawTrailers.length || (expected !== undefined && size !== expected)) throw invalidResponse();
    signal.throwIfAborted();
    return Buffer.concat(chunks, size);
  } catch (error) {
    signal.throwIfAborted();
    throw error;
  } finally { response?.destroy(); }
}

/** Compile trusted Host configuration. Request URLs are only exact Map keys. */
export function createStaticTargets({ dataRoot, targets } = {}) {
  const approved = new Map();
  let source;
  for (const entry of targets === undefined ? [] : list(targets, MAX_TARGETS)) {
    const target = parseTarget(entry);
    if (approved.has(target.url)) throw invalidConfig();
    approved.set(target.url, target);
  }
  for (const target of approved.values()) {
    if (target.port !== null) continue;
    source ??= pinDirectories(dataRoot);
    let remaining = SNAPSHOT_BYTES;
    for (const [path, filename] of target.routes) {
      const file = pinFile(source, filename, Math.min(PAGE_BYTES, remaining));
      remaining -= file.size;
      target.routes.set(path, file);
    }
  }
  return Object.freeze({
    has(url) { return approved.has(url); },
    async snapshot(url, { signal } = {}) {
      signal?.throwIfAborted();
      const target = approved.get(url);
      if (!target) throw new Error('Static target is not configured');
      const deadline = AbortSignal.timeout(SNAPSHOT_MS);
      const budget = signal ? AbortSignal.any([signal, deadline]) : deadline;
      const pages = new Map();
      let remaining = SNAPSHOT_BYTES;
      try {
        for (const [path, file] of target.routes) {
          budget.throwIfAborted();
          const maxBytes = Math.min(PAGE_BYTES, remaining);
          const bytes = file ? await readPinned(source, file, maxBytes, budget) : await requestPage(target.port, path, maxBytes, budget);
          remaining -= bytes.length;
          pages.set(path, bytes);
        }
        budget.throwIfAborted();
        return { pathname: target.pathname, pages };
      } catch (error) {
        budget.throwIfAborted();
        throw error;
      }
    },
  });
}
