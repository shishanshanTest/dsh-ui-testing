import { createHash, randomUUID } from 'node:crypto';
import { constants, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { extname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { libraryAutomationCase } from './fixture-automation.js';

const APPLICATION_ID = 0x44534857;
const FIXTURE_URL = 'fixture://library/';
const MODES = new Set(['explorer-only', 'discovery', 'requirement', 'hybrid']);
const FIELD_NAMES = new Map(Object.entries({
  listProjects: [], createProject: ['name'], listRuns: ['projectId'],
  createRun: ['projectId', 'mode', 'url', 'requirementsText'], createAutomationRun: ['projectId', 'caseId', 'review'],
  startRun: ['runId'], pauseRun: ['runId'], resumeRun: ['runId'], cancelRun: ['runId'],
  status: ['runId'], graph: ['runId'], design: ['runId'], report: ['runId'],
  pageDetail: ['runId', 'stateHash'], evidence: ['runId', 'filename'],
  visualHistory: ['projectId'], visualCreate: ['projectId', 'capture'], visualConfirm: ['projectId', 'baselineId'],
  visualCompare: ['projectId', 'baselineId', 'capture'], visualEvidence: ['projectId', 'evidenceToken'],
}));
const HASH = /^[0-9a-f]{64}$/;
const FILENAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const ACTIVE = "status IN ('running', 'pausing', 'cancelling')";
const RESERVED = `(${ACTIVE} OR status = 'cleanup-unconfirmed')`;
const CLEANUP_TIMEOUT_MS = 20_000;
const CLEANUP_UNCONFIRMED = 'CLEANUP_UNCONFIRMED';
const MIB = 1024 * 1024;
const EVIDENCE_LIMITS = new Map([
  ['.txt', ['text/plain', 2 * MIB]], ['.json', ['application/json', MIB]], ['.png', ['image/png', 8 * MIB]],
]);
const jobs = new Map(); // in-process capabilities, never reconstructed from the journal
const ok = value => ({ ok: true, value });
const fail = code => ({ ok: false, code });
const now = () => new Date().toISOString();

function text(value, maxBytes, { empty = false } = {}) {
  return typeof value === 'string' && value.length <= maxBytes && value.isWellFormed() &&
    !value.includes('\0') && (empty || !!value.trim()) && Buffer.byteLength(value) <= maxBytes;
}

function validRequest(request, fields, targets) {
  if (Reflect.ownKeys(request).some(key => key !== 'op' && !fields.includes(key))) return false;
  if (fields.some(key => key !== 'requirementsText' && !Object.hasOwn(request, key))) return false;
  if (fields.includes('projectId') && !text(request.projectId, 128)) return false;
  if (fields.includes('runId') && !text(request.runId, 128)) return false;
  switch (request.op) {
  case 'createProject': return text(request.name, 256);
  case 'createAutomationRun': return request.review === 'approve-fixture-case-v1' && !!libraryAutomationCase(request.caseId);
  case 'createRun':
    return MODES.has(request.mode) && (request.url === FIXTURE_URL || targets?.has(request.url) ||
      (request.mode === 'requirement' && request.url === '' && text(request.requirementsText, 64 * 1024))) &&
      (request.requirementsText === undefined || text(request.requirementsText, 64 * 1024, { empty: true })) &&
      (request.mode === 'requirement' || request.mode === 'hybrid' || !request.requirementsText);
  case 'pageDetail': return typeof request.stateHash === 'string' && HASH.test(request.stateHash);
  case 'evidence': return typeof request.filename === 'string' && FILENAME.test(request.filename);
  default: return true;
  }
}

function transact(db, action, check = () => {}) {
  check();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    check();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}

function cleanupUnconfirmed(error, seen = new Set()) {
  if (!error || seen.has(error)) return false;
  seen.add(error);
  return error.code === CLEANUP_UNCONFIRMED || cleanupUnconfirmed(error.cause, seen) ||
    (error instanceof AggregateError && error.errors.some(inner => cleanupUnconfirmed(inner, seen)));
}

function boundedJson(value, max) {
  const encoded = JSON.stringify(value);
  if (encoded === undefined || Buffer.byteLength(encoded) > max) throw new Error('Invalid workflow result');
  return encoded;
}

function evidenceLocation(root, directory) {
  if (directory === undefined || directory === null) return null;
  if (typeof directory !== 'string' || !isAbsolute(directory) || resolve(directory) !== directory) {
    throw new Error('Invalid workflow evidence directory');
  }
  const key = relative(root, directory);
  if (!key || key === '..' || key.startsWith(`..${sep}`) || isAbsolute(key) || realpathSync(directory) !== directory) {
    throw new Error('Workflow evidence directory is outside its root');
  }
  const stat = lstatSync(directory, { bigint: true });
  if (!stat.isDirectory()) throw new Error('Invalid workflow evidence directory');
  return { key, device: String(stat.dev), inode: String(stat.ino) };
}

async function readEvidence(root, location, artifact) {
  const { filename, sha256, sizeBytes, mediaType } = artifact;
  const [mimeType, max] = EVIDENCE_LIMITS.get(extname(filename)) ?? [];
  if (!location || !mimeType || mimeType !== mediaType || typeof sha256 !== 'string' || !HASH.test(sha256) ||
      !Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > max) return fail('EVIDENCE_UNAVAILABLE');
  const directory = join(root, location.key);
  const pathname = join(directory, filename);
  const verifyDirectory = async () => {
    const stat = await lstat(directory, { bigint: true });
    if (!stat.isDirectory() || String(stat.dev) !== location.device || String(stat.ino) !== location.inode ||
        await realpath(directory) !== directory) throw new Error('Evidence directory changed');
  };
  try {
    await verifyDirectory();
    const file = await open(pathname, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      await verifyDirectory();
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size !== sizeBytes) return fail('EVIDENCE_UNAVAILABLE');
      const buffer = Buffer.allocUnsafe(sizeBytes + 1);
      let length = 0;
      while (length < buffer.length) {
        const { bytesRead } = await file.read(buffer, length, buffer.length - length, length);
        if (!bytesRead) break;
        length += bytesRead;
      }
      const bytes = buffer.subarray(0, length);
      if (length !== sizeBytes || createHash('sha256').update(bytes).digest('hex') !== sha256) {
        return fail('EVIDENCE_UNAVAILABLE');
      }
      return ok({ filename, mimeType, sha256, sizeBytes, base64: bytes.toString('base64') });
    } finally {
      await file.close();
    }
  } catch {
    return fail('EVIDENCE_UNAVAILABLE');
  }
}

function processGone(pid) {
  // A PID check never grants process ownership. A live, reused, or indeterminate
  // PID stays reserved; only ESRCH lets us record the loss of the Host witness.
  try { process.kill(pid, 0); } catch (error) { return error.code === 'ESRCH'; }
  return false;
}

function quarantineLostHost(db) {
  const active = db.prepare(`SELECT id, generation, worker_pid FROM runs WHERE ${ACTIVE}`).get();
  if (active && processGone(active.worker_pid)) {
    db.prepare(`UPDATE runs SET status = 'cleanup-unconfirmed', worker_pid = NULL, error_code = ?, updated_at = ?
      WHERE id = ? AND generation = ? AND ${ACTIVE}`).run(CLEANUP_UNCONFIRMED, now(), active.id, active.generation);
  }
}

function openDatabase(root) {
  if (typeof root !== 'string' || !isAbsolute(root) || resolve(root) !== root || root === parse(root).root ||
      !lstatSync(root).isDirectory() || realpathSync(root) !== root) {
    throw new TypeError('Workflow data root must be an existing canonical directory');
  }
  const filename = join(root, 'workflow.sqlite');
  const anchor = join(root, '.workflow-provisioned');
  const privateFile = (path, optional = false) => {
    const stat = lstatSync(path, { bigint: true, throwIfNoEntry: !optional });
    if (stat && (!stat.isFile() || stat.nlink !== 1n || Number(stat.uid) !== process.getuid() || (stat.mode & 0o777n) !== 0o600n)) {
      throw new Error('Unsafe workflow database path');
    }
    return stat;
  };
  const rootStat = lstatSync(root, { bigint: true });
  const fresh = !privateFile(anchor, true);
  const checkSidecars = () => {
    privateFile(`${filename}-journal`, true);
    if (privateFile(`${filename}-wal`, true) || privateFile(`${filename}-shm`, true)) throw new Error('Unexpected workflow SQLite sidecar');
  };
  checkSidecars();
  if (fresh) {
    if (privateFile(filename, true)) throw new Error('Workflow provisioning marker is missing');
    // Exclusive marker before the DB: interruption leaves an explicit fail-closed state.
    writeFileSync(anchor, randomUUID(), { flag: 'wx', mode: 0o600, flush: true });
    writeFileSync(filename, '', { flag: 'wx', mode: 0o600 });
  }
  const anchorStat = privateFile(anchor);
  const fileStat = privateFile(filename, true);
  if (!fileStat) throw new Error('Workflow database is missing');
  const identity = readFileSync(anchor, 'utf8');
  if (!/^[a-f0-9-]{36}$/.test(identity)) throw new Error('Invalid workflow provisioning marker');
  const same = (left, right) => left.dev === right?.dev && left.ino === right?.ino;
  const check = () => {
    if (!same(rootStat, lstatSync(root, { bigint: true })) || realpathSync(root) !== root ||
        !same(fileStat, privateFile(filename)) || !same(anchorStat, privateFile(anchor))) {
      throw new Error('Workflow storage changed');
    }
    checkSidecars();
  };
  check();
  const fileUrl = pathToFileURL(filename);
  fileUrl.searchParams.set('mode', 'rw');
  const db = new DatabaseSync(fileUrl, { timeout: 2_000, allowExtension: false });
  try {
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL');
    transact(db, () => {
      const applicationId = db.prepare('PRAGMA application_id').get().application_id;
      const version = db.prepare('PRAGMA user_version').get().user_version;
      if (applicationId === APPLICATION_ID && version === 1) {
        if (db.prepare('SELECT identity FROM provision').get()?.identity !== identity) throw new Error('Workflow database identity mismatch');
        if (db.prepare('PRAGMA journal_mode').get().journal_mode !== 'delete') throw new Error('Unexpected workflow journal mode');
        quarantineLostHost(db);
        return;
      }
      if (!fresh || applicationId !== 0 || version !== 0 || db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
        throw new Error('Unknown workflow database schema');
      }
      db.exec(`
        CREATE TABLE provision (identity TEXT PRIMARY KEY) STRICT;
        CREATE TABLE projects (
          id TEXT PRIMARY KEY, owner_key TEXT NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL
        ) STRICT;
        CREATE TABLE runs (
          id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
          mode TEXT NOT NULL, url TEXT NOT NULL, requirements_text TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'created' CHECK (status IN
            ('created','running','pausing','paused','cancelling','cancelled','completed','failed','cleanup-unconfirmed')),
          generation INTEGER NOT NULL DEFAULT 0 CHECK (generation >= 0),
          worker_pid INTEGER, error_code TEXT,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
          CHECK ((${ACTIVE}) = (worker_pid IS NOT NULL)), CHECK (worker_pid > 0)
        ) STRICT;
        CREATE TABLE results (
          run_id TEXT PRIMARY KEY REFERENCES runs(id),
          graph TEXT NOT NULL CHECK (json_valid(graph)), design TEXT NOT NULL CHECK (json_valid(design)),
          report TEXT NOT NULL, evidence_location TEXT CHECK (json_valid(evidence_location))
        ) STRICT;
        CREATE INDEX projects_owner ON projects(owner_key);
        CREATE INDEX runs_project ON runs(project_id);
        CREATE UNIQUE INDEX one_reserved_run ON runs((1)) WHERE ${RESERVED};
        PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = 1;
      `);
      db.prepare('INSERT INTO provision VALUES (?)').run(identity);
    }, check);
    const schemaVersion = db.prepare('PRAGMA schema_version');
    const schemaCookie = schemaVersion.get().schema_version;
    return { db, check: () => {
      check();
      if (schemaVersion.get().schema_version !== schemaCookie) throw new Error('Workflow schema changed');
    } };
  } catch (error) {
    db.close();
    throw error;
  }
}

const projectView = row => ({ id: row.id, name: row.name, createdAt: row.created_at });
const runView = row => ({ id: row.id, projectId: row.project_id, mode: row.mode, url: row.url,
  ...(row.mode === 'automation' ? { caseId: row.requirements_text } : { requirementsText: row.requirements_text }),
  status: row.status, generation: row.generation,
  createdAt: row.created_at, updatedAt: row.updated_at, ...(row.error_code ? { code: row.error_code } : {}) });

export function openWorkflow({ dataRoot, execute, targets, visual }) {
  if (typeof execute !== 'function') throw new TypeError('Workflow requires a trusted executor');
  const { db, check } = openDatabase(dataRoot);
  const write = action => transact(db, action, check);
  let closing;
  let ownedJob;
  const findProject = (id, owner) => db.prepare('SELECT * FROM projects WHERE id = ? AND owner_key = ?').get(id, owner);
  const findRun = (id, owner) => db.prepare(`SELECT r.* FROM runs r JOIN projects p ON r.project_id = p.id
    WHERE r.id = ? AND p.owner_key = ?`).get(id, owner);
  const readRun = id => db.prepare('SELECT * FROM runs WHERE id = ?').get(id);
  const transition = (row, status, workerPid, code = null, generation = row.generation) => db.prepare(`UPDATE runs
    SET status = ?, generation = ?, worker_pid = ?, error_code = ?, updated_at = ?
    WHERE id = ? AND generation = ? AND status = ? RETURNING *`)
    .get(status, generation, workerPid, code, now(), row.id, row.generation, row.status);
  const jobKey = id => `${dataRoot}/${id}`;

  function launch(row) {
    const controller = new AbortController();
    const job = { id: row.id, generation: row.generation, controller, timedOut: false };
    ownedJob = job;
    jobs.set(jobKey(row.id), job);
    const input = { runId: row.id, mode: row.mode, url: row.url,
      ...(row.mode === 'automation' ? { caseId: row.requirements_text } : { requirementsText: row.requirements_text }),
      signal: controller.signal };
    const execution = Promise.resolve().then(() => {
      input.signal.throwIfAborted();
      return execute(input);
    }).then(value => ({ value }), error => ({ error, rejected: true }));
    const deadline = new Promise(resolveDeadline => {
      job.abort = () => {
        if (controller.signal.aborted) return;
        job.timer = setTimeout(() => {
          job.timedOut = true;
          resolveDeadline({ error: { code: CLEANUP_UNCONFIRMED }, rejected: true });
        }, CLEANUP_TIMEOUT_MS);
        controller.abort();
      };
    });
    job.done = Promise.race([execution, deadline]).then(outcome => {
      clearTimeout(job.timer);
      return write(() => {
        const current = readRun(row.id);
        if (current.generation !== row.generation || current.worker_pid !== process.pid) return current;
        const stopping = current.status === 'pausing' || current.status === 'cancelling';
        const abortConfirmed = outcome.error === controller.signal.reason;
        if (job.timedOut || cleanupUnconfirmed(outcome.error) ||
            (stopping && outcome.rejected && !abortConfirmed && outcome.error?.cleanupConfirmed !== true)) {
          return transition(current, 'cleanup-unconfirmed', null, CLEANUP_UNCONFIRMED);
        }
        if (stopping) return transition(current, current.status === 'pausing' ? 'paused' : 'cancelled', null);
        if (outcome.rejected) {
          const dependencyCode=outcome.error?.code;
          const safeCode=typeof dependencyCode==='string'&&/^(?:PLAYWRIGHT_CORE_(?:MISSING|PATH_MISMATCH|INTEGRITY_MISMATCH|VERSION_MISMATCH|IDENTITY_MISMATCH|API_MISMATCH)|BROWSER_(?:PLATFORM_MISMATCH|PATH_MISMATCH|REVISION_MISMATCH|INTEGRITY_MISMATCH|CACHE_MISSING))$/.test(dependencyCode);
          return transition(current,'failed',null,safeCode?dependencyCode:'RUN_FAILED');
        }
        const { graph, design, report, evidenceDir } = outcome.value ?? {};
        let encoded;
        try {
          if (!Array.isArray(graph?.pages) || graph.pages.length > 100 || !text(report, MIB, { empty: true })) {
            throw new Error('Invalid workflow result');
          }
          encoded = [boundedJson(graph, 8 * MIB), boundedJson(current.mode === 'explorer-only' ? null : design, 8 * MIB),
            report, JSON.stringify(evidenceLocation(dataRoot, evidenceDir))];
        } catch {
          return transition(current, 'failed', null, 'RUN_FAILED');
        }
        db.prepare('INSERT INTO results VALUES (?, ?, ?, ?, ?)').run(row.id, ...encoded);
        return transition(current, 'completed', null);
      });
    }).finally(() => {
      if (ownedJob === job) ownedJob = undefined;
      jobs.delete(jobKey(row.id));
    });
    // A failed commit leaves the durable active claim in place. Never launch another job on its behalf.
    void job.done.catch(() => {});
  }

  function claim(owner, id, op) {
    const transitionResult = write(() => {
      quarantineLostHost(db);
      const row = findRun(id, owner);
      if (!row) return { reply: fail('NOT_FOUND') };
      if (row.status === 'cleanup-unconfirmed') return { reply: fail(CLEANUP_UNCONFIRMED) };
      // A repeat start is a read of the original intent, never an implicit retry.
      if (op === 'startRun' && row.status !== 'created' ||
          op === 'resumeRun' && row.status === 'running' && row.generation > 1) {
        return { reply: ok(runView(row)) };
      }
      const expected = op === 'startRun' ? 'created' : 'paused';
      if (row.status !== expected) return { reply: fail('INVALID_STATE') };
      const reserved = db.prepare(`SELECT status FROM runs WHERE ${RESERVED}`).get();
      if (reserved) return { reply: fail(reserved.status === 'cleanup-unconfirmed' ? CLEANUP_UNCONFIRMED : 'BUSY') };
      return { row: transition(row, 'running', process.pid, null, row.generation + 1) };
    });
    if (transitionResult.reply) return transitionResult.reply;
    launch(transitionResult.row);
    return ok(runView(transitionResult.row));
  }

  async function stop(id, owner, cancel) {
    const decision = write(() => {
      quarantineLostHost(db);
      const row = owner === undefined ? readRun(id) : findRun(id, owner);
      if (!row) return { reply: fail('NOT_FOUND') };
      if (row.status === 'cleanup-unconfirmed') return { reply: fail(CLEANUP_UNCONFIRMED) };
      const stopped = cancel ? 'cancelled' : 'paused';
      if (row.status === stopped) return { reply: ok(runView(row)) };
      if (cancel && ['created', 'paused'].includes(row.status)) {
        return { reply: ok(runView(transition(row, 'cancelled', null))) };
      }
      if (!['running', 'pausing', ...(cancel ? ['cancelling'] : [])].includes(row.status)) {
        return { reply: fail('INVALID_STATE') };
      }
      const job = jobs.get(jobKey(id));
      if (row.worker_pid !== process.pid || job?.generation !== row.generation) return { reply: fail('BUSY') };
      const next = cancel ? 'cancelling' : 'pausing';
      if (row.status !== next) transition(row, next, process.pid);
      return { job };
    });
    if (decision.reply) return decision.reply;
    decision.job.abort();
    return ok(runView(await decision.job.done));
  }

  async function readResult(run, request) {
    if (run.status !== 'completed') return fail('NOT_READY');
    const result = db.prepare('SELECT * FROM results WHERE run_id = ?').get(run.id);
    if (!result) return fail('WORKFLOW_UNAVAILABLE');
    if (request.op === 'report') return ok(result.report);
    if (request.op === 'design') return ok(JSON.parse(result.design));
    const graph = JSON.parse(result.graph);
    if (request.op === 'graph') return ok(graph);
    if (request.op === 'pageDetail') {
      const page = graph.pages.find(page => page?.stateHash === request.stateHash);
      return page ? ok(page) : fail('NOT_FOUND');
    }
    const matches = graph.pages.flatMap(page => Array.isArray(page?.artifacts) ? page.artifacts : [])
      .filter(artifact => artifact?.filename === request.filename);
    if (!matches.length) return fail('NOT_FOUND');
    if (matches.length !== 1) return fail('EVIDENCE_UNAVAILABLE');
    return readEvidence(dataRoot, JSON.parse(result.evidence_location), matches[0]);
  }

  async function dispatchVisual(actor, request) {
    if (!findProject(request.projectId, actor.key)) return fail('NOT_FOUND');
    if (!visual) return fail('WORKFLOW_UNAVAILABLE');
    if (!Object.hasOwn(request, 'capture')) return visual.dispatch(request, {actorKey:actor.key});
    const capture = request.capture;
    if (!capture || Object.keys(capture).length !== 2 || !Object.hasOwn(capture,'runId') || !Object.hasOwn(capture,'stateHash') ||
        !text(capture.runId,128) || typeof capture.stateHash !== 'string' || !HASH.test(capture.stateHash)) return fail('INVALID_INPUT');
    const run = findRun(capture.runId,actor.key);
    if (!run || run.project_id !== request.projectId) return fail('NOT_FOUND');
    if (run.status !== 'completed') return fail('NOT_READY');
    return visual.dispatch(request, {actorKey:actor.key, async readCapture() {
      const result = db.prepare('SELECT * FROM results WHERE run_id = ?').get(run.id);
      if (!result) return null;
      const matches = JSON.parse(result.graph).pages.filter(page => page.stateHash === capture.stateHash);
      if (matches.length !== 1 || !matches[0].visualIdentity) return null;
      const png = matches[0].artifacts?.find(artifact => artifact.kind === 'png');
      if (!png) return null;
      const read = await readEvidence(dataRoot, JSON.parse(result.evidence_location), png);
      return read.ok ? { png: Buffer.from(read.value.base64, 'base64'), identity: matches[0].visualIdentity } : null;
    }});
  }

  async function dispatch(actor, request) {
    if (closing) return fail('WORKFLOW_UNAVAILABLE');
    if (!request || typeof request !== 'object' || Array.isArray(request) || !Object.hasOwn(request, 'op')) return fail('INVALID_INPUT');
    const { op } = request;
    const fields = FIELD_NAMES.get(op);
    if (!fields) return fail('INVALID_INPUT');
    if (!text(actor?.key, 256) || !Array.isArray(actor?.permissions) || !actor.permissions.includes(op)) return fail('FORBIDDEN');
    if (!validRequest(request, fields, targets)) return fail('INVALID_INPUT');
    try {
      check();
      switch (op) {
      case 'listProjects': return ok(db.prepare('SELECT * FROM projects WHERE owner_key = ? ORDER BY rowid').all(actor.key).map(projectView));
      case 'createProject': {
        const project = { id: randomUUID(), name: request.name.trim(), createdAt: now() };
        db.prepare('INSERT INTO projects (id, owner_key, name, created_at) VALUES (?, ?, ?, ?)')
          .run(project.id, actor.key, project.name, project.createdAt);
        return ok(project);
      }
      case 'listRuns':
      case 'createRun':
      case 'createAutomationRun': {
        const project = findProject(request.projectId, actor.key);
        if (!project) return fail('NOT_FOUND');
        if (op === 'listRuns') return ok(db.prepare('SELECT * FROM runs WHERE project_id = ? ORDER BY rowid').all(project.id).map(runView));
        const id = randomUUID();
        const createdAt = now();
        const automation = op === 'createAutomationRun';
        // For an automation run, this otherwise unused text field persists the reviewed fixture-case key.
        db.prepare(`INSERT INTO runs (id, project_id, mode, url, requirements_text, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, project.id, automation ? 'automation' : request.mode,
          automation ? FIXTURE_URL : request.url, automation ? request.caseId : request.requirementsText ?? '', createdAt, createdAt);
        return ok(runView(findRun(id, actor.key)));
      }
      case 'visualHistory': case 'visualCreate': case 'visualConfirm': case 'visualCompare': case 'visualEvidence':
        return await dispatchVisual(actor,request);
      case 'startRun':
      case 'resumeRun': return claim(actor.key, request.runId, op);
      case 'pauseRun':
      case 'cancelRun': return await stop(request.runId, actor.key, op === 'cancelRun');
      default: {
        const run = findRun(request.runId, actor.key);
        if (!run) return fail('NOT_FOUND');
        if (op === 'status') return ok(runView(run));
        return await readResult(run, request);
      }
      }
    } catch {
      return fail('WORKFLOW_UNAVAILABLE');
    }
  }

  function close() {
    closing ??= Promise.resolve().then(async () => {
      const job = ownedJob;
      try {
        if (job) {
          // Even if writing the stop intent fails, ask the trusted executor to drain.
          try { await stop(job.id, undefined, true); }
          finally { job.abort(); await job.done; }
        }
      } finally {
        db.close();
      }
    });
    return closing;
  }

  return { dispatch, close };
}
