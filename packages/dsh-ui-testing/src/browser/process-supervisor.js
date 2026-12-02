import { execFile } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const identityFields = ['pid', 'startedAt', 'executable', 'uid', 'ppid', 'pgid'];

// Stock macOS JXA bridges the system libproc ABI without a compiler, native addon,
// PATH lookup, ps's second-resolution timestamps, or user-controlled argv/title.
// Darwin's supported x64/arm64 targets are little endian. Field offsets are from
// <sys/proc_info.h> (PROC_PIDTBSDINFO, struct proc_bsdinfo, 136 bytes).
const nativeProbe = String.raw`
ObjC.import('Foundation');
ObjC.bindFunction('__error', ['int *', []]);
ObjC.bindFunction('proc_pidinfo', ['int', ['int', 'int', 'uint64_t', 'void *', 'int']]);
ObjC.bindFunction('proc_pidpath', ['int', ['int', 'void *', 'uint32_t']]);
ObjC.bindFunction('proc_listpids', ['int', ['uint32_t', 'uint32_t', 'void *', 'int']]);

function u32(bytes, i) {
  return bytes[i] + 256 * bytes[i + 1] + 65536 * bytes[i + 2] + 16777216 * bytes[i + 3];
}
function u64(bytes, i) {
  return u32(bytes, i) + 4294967296 * u32(bytes, i + 4);
}
function basic(pid) {
  const size = 136;
  const data = $.NSMutableData.dataWithLength(size);
  const bytes = data.mutableBytes;
  const errno = $.__error();
  errno[0] = 0;
  const count = $.proc_pidinfo(pid, 3, 0, bytes, size);
  const code = errno[0];
  if (count === 0 && code === 3) { // ESRCH also means a zombie has no BSD info.
    if (list(1, 0).includes(pid)) throw Error('process table still contains unreadable PID');
    return null;
  }
  if (count !== size || u32(bytes, 12) !== pid) throw Error('process metadata is unavailable');
  const seconds = u64(bytes, 120);
  const micros = u64(bytes, 128);
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || !(micros >= 0 && micros < 1000000)) {
    throw Error('process start time is unavailable');
  }
  return {
    pid, startedAt: seconds + '.' + ('000000' + micros).slice(-6),
    uid: u32(bytes, 20), ppid: u32(bytes, 16), pgid: u32(bytes, 100),
  };
}
function path(pid) {
  const size = 4096; // PROC_PIDPATHINFO_MAXSIZE
  const data = $.NSMutableData.dataWithLength(size);
  const count = $.proc_pidpath(pid, data.mutableBytes, size);
  if (count <= 0 || count >= size) throw Error('process executable is unavailable');
  const text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(
    data.subdataWithRange($.NSMakeRange(0, count)), $.NSUTF8StringEncoding));
  if (typeof text !== 'string' || text[0] !== '/' || text.includes('\0')) throw Error('invalid executable path');
  return text;
}
function identify(pid) {
  const before = basic(pid);
  if (before === null) return null;
  const executable = path(pid);
  const after = basic(pid);
  if (JSON.stringify(before) !== JSON.stringify(after) || executable !== path(pid)
      || JSON.stringify(after) !== JSON.stringify(basic(pid))) throw Error('unstable process identity');
  return { ...before, executable };
}
function list(type, id) {
  const size = 65536; // Bound PID enumeration to 16K entries; a full buffer is uncertain.
  const data = $.NSMutableData.dataWithLength(size);
  const bytes = data.mutableBytes;
  const errno = $.__error();
  errno[0] = 0;
  const count = $.proc_listpids(type, id, bytes, size);
  const code = errno[0];
  if (count < 0 || count >= size || count % 4 !== 0 || (count === 0 && (code !== 0 || type === 1))) {
    throw Error('process table is unavailable');
  }
  const pids = [];
  for (let i = 0; i < count; i += 4) {
    const pid = u32(bytes, i);
    if (type === 1 && pid === 0) continue; // Kernel task, never a valid input PID.
    if (!Number.isInteger(pid) || pid <= 0 || pid > 2147483647) throw Error('invalid process table entry');
    pids.push(pid);
  }
  return pids.sort((a, b) => a - b);
}
function tree(pid, owner, limit) {
  const root = identify(pid);
  if (!root || root.uid !== owner) throw Error('root is not currently owned');
  const members = new Map([[pid, root]]);
  // Iterating a Map also visits children appended during this walk.
  for (const parent of members.values()) {
    for (const child of list(6, parent.pid)) { // PROC_PPID_ONLY
      if (members.has(child) || members.size >= limit) throw Error('invalid or oversized process tree');
      const identity = identify(child);
      if (!identity || identity.uid !== owner || identity.ppid !== parent.pid
          || Number(identity.startedAt) < Number(parent.startedAt)) throw Error('unverified descendant');
      members.set(child, identity);
    }
  }
  // Do not adopt processes merely because they share the group; an orphan or
  // unrelated group member has no currently verifiable parent chain.
  if (root.pgid === pid) {
    const group = list(2, pid); // PROC_PGRP_ONLY
    if (!group.includes(pid) || group.some(member => members.get(member)?.pgid !== pid)
        || [...members.values()].some(member => member.pgid === pid && !group.includes(member.pid))) {
      throw Error('unverified process group membership');
    }
  }
  return [...members.values()];
}
function run(args) {
  const mode = args[0];
  const pid = Number(args[1]);
  if (mode === 'identity') return JSON.stringify(identify(pid));
  if (mode === 'group') return JSON.stringify(list(2, pid).length ? 'occupied' : 'empty');
  if (mode === 'tree') {
    const owner = Number(args[2]);
    const limit = Number(args[3]);
    const first = JSON.stringify(tree(pid, owner, limit));
    if (first !== JSON.stringify(tree(pid, owner, limit))) throw Error('unstable process tree');
    return first;
  }
  throw Error('invalid probe mode');
}`;

function unknown(message) {
  return Object.assign(new Error(message), { code: 'PROCESS_SUPERVISION_UNKNOWN' });
}

const validPid = pid => Number.isInteger(pid) && pid > 0 && pid <= 2147483647;
const validUid = uid => Number.isInteger(uid) && uid >= 0 && uid <= 4294967295;

function readIdentity(value) {
  if (!value || typeof value !== 'object') throw new TypeError('process identity is required');
  const { pid, startedAt, executable, uid, ppid, pgid } = value;
  if (!validPid(pid) || !validPid(pgid) || (ppid !== 0 && !validPid(ppid)) || !validUid(uid)
      || typeof startedAt !== 'string' || !/^[1-9]\d{0,15}\.\d{6}$/.test(startedAt)
      || typeof executable !== 'string' || executable.length > 4095 || !isAbsolute(executable) || executable.includes('\0')) {
    throw new TypeError('invalid process identity');
  }
  return { pid, startedAt, executable, uid, ppid, pgid };
}

const equalIdentity = (a, b) => identityFields.every(field => field === 'ppid' || a[field] === b[field]);

/**
 * Read-only macOS process inspection. startedAt is Unix seconds with six fractional digits.
 * `verify` compares PID, start time, executable, effective UID and process group; PPID is
 * mutable on reparenting and is checked by `snapshotTree` for ancestry. Verification does not
 * confer ownership. Use a previously trusted identity as the root of supervision.
 * `snapshotTree` checks a same-UID live root twice and returns descendants, excluding root.
 * `verifyGroup` is only meaningful for a known exclusive group leader (pgid === pid) and
 * reports numeric group occupancy, not member ownership. Check persisted identities separately.
 * Neither check is atomic or suitable as authority to signal a PID or group. Descendants
 * which reparent and leave the group between samples cannot be discovered retroactively.
 */
export function createProcessSupervisor({ timeoutMs = 3_000, maxTreeSize = 256 } = {}) {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 15_000) throw new RangeError('invalid process probe timeout');
  if (!Number.isInteger(maxTreeSize) || maxTreeSize < 1 || maxTreeSize > 1024) throw new RangeError('invalid process tree limit');

  async function probe(mode, pid, args, parse) {
    if (process.platform !== 'darwin' || !['arm64', 'x64'].includes(process.arch)) {
      throw Object.assign(new Error('native process supervision is unavailable on this platform'), { code: 'PROCESS_SUPERVISION_UNSUPPORTED' });
    }
    try {
      const { stdout } = await exec('/usr/bin/osascript', ['-l', 'JavaScript', '-e', nativeProbe, '--', mode, String(pid), ...args], {
        env: { LANG: 'C', PATH: '/usr/bin:/bin' },
        timeout: timeoutMs,
        killSignal: 'SIGKILL', // The deadline can stop only this owned probe helper, never a target PID.
        maxBuffer: 256 * 1024,
      });
      return parse(JSON.parse(stdout));
    } catch {
      throw unknown(`could not confirm process ${mode} for PID ${pid}`);
    }
  }

  async function identify(pid) {
    if (!validPid(pid)) throw new TypeError('invalid process ID');
    return probe('identity', pid, [], result => {
      if (result === null) return null;
      const identity = readIdentity(result);
      if (identity.pid !== pid) throw unknown('process probe returned the wrong PID');
      return identity;
    });
  }

  async function verify(identity) {
    const expected = readIdentity(identity);
    const current = await identify(expected.pid);
    if (current === null) return 'gone';
    return equalIdentity(expected, current) ? 'same' : 'mismatch';
  }

  async function snapshotTree(identity) {
    const expected = readIdentity(identity);
    if (expected.uid !== process.geteuid?.()) throw unknown('process tree root is not owned by the effective user');
    return probe('tree', expected.pid, [String(expected.uid), String(maxTreeSize)], result => {
      if (!Array.isArray(result) || result.length > maxTreeSize) throw unknown('invalid process tree');
      const [root, ...descendants] = result.map(readIdentity);
      if (!root || !equalIdentity(root, expected) || root.ppid !== expected.ppid) throw unknown('process tree root changed');
      return descendants;
    });
  }

  async function verifyGroup(identity) {
    const expected = readIdentity(identity);
    if (expected.pid !== expected.pgid || expected.uid !== process.geteuid?.()) {
      throw unknown('process group requires an owned group leader identity');
    }
    return probe('group', expected.pgid, [], result => {
      if (result !== 'occupied' && result !== 'empty') throw unknown('invalid process group occupancy');
      return result;
    });
  }

  return Object.freeze({ identify, verify, snapshotTree, verifyGroup });
}
