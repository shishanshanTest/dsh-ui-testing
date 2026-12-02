import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { mkdir, mkdtemp, realpath, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const url = 'fixture://library/';
const ops = ['listProjects', 'createProject', 'listRuns', 'createRun', 'startRun', 'pauseRun',
  'resumeRun', 'cancelRun', 'status', 'graph', 'design', 'pageDetail', 'evidence', 'report'];
const owner = { key: 'fixture-owner', permissions: ops };
const other = { key: 'other-owner', permissions: ops };
const noExecute = () => assert.fail('creating a run must not execute it');
const denied = code => ({ ok: false, code });

async function setup(t, execute = noExecute) {
  const { openWorkflow } = await import('../src/host/workflow.js');
  const root = await mkdtemp(join(await realpath(tmpdir()), 'b5-workflow-'));
  const workflows = [];
  t.after(async () => {
    await Promise.all(workflows.map(workflow => workflow.close()));
    await rm(root, { recursive: true });
  });
  const open = (runner = execute, options) => {
    const workflow = openWorkflow({ dataRoot: root, execute: runner, ...options });
    workflows.push(workflow);
    return workflow;
  };
  return { root, open };
}

async function value(workflow, request, actor = owner) {
  const result = await workflow.dispatch(actor, request);
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value;
}

async function createRun(workflow, options = {}, actor = owner) {
  const project = await value(workflow, { op: 'createProject', name: 'Fixture' }, actor);
  return value(workflow, { op: 'createRun', projectId: project.id, mode: 'discovery', url, ...options }, actor);
}

test('persists a single owner-scoped project and run catalog for all four modes', async t => {
  const { open } = await setup(t);
  const original = open();
  const project = await value(original, { op: 'createProject', name: 'Library' });
  const runs = [];
  for (const mode of ['explorer-only', 'discovery', 'requirement', 'hybrid']) {
    const requirementsText = ['requirement', 'hybrid'].includes(mode) ? 'REQ-1: / contains "Library"' : '';
    const run = await value(original, { op: 'createRun', projectId: project.id, mode, url, requirementsText });
    assert.deepEqual(run, { id: run.id, projectId: project.id, mode, url, requirementsText,
      status: 'created', generation: 0, createdAt: run.createdAt, updatedAt: run.updatedAt });
    assert.equal(new Date(run.createdAt).toISOString(), run.createdAt);
    runs.push(run);
  }
  await original.close();
  const reopened = open();
  assert.deepEqual(await value(reopened, { op: 'listProjects' }), [project]);
  assert.deepEqual(await value(reopened, { op: 'listRuns', projectId: project.id }), runs);
  assert.deepEqual(await value(reopened, { op: 'status', runId: runs[0].id }), runs[0]);
  assert.deepEqual(await value(reopened, { op: 'listProjects' }, other), []);
});

test('requires the exact operation permission and DB ownership independently', async t => {
  const { open } = await setup(t);
  const workflow = open();
  const run = await createRun(workflow);
  for (const op of ops) {
    const actor = { key: owner.key, permissions: ops.filter(permission => permission !== op) };
    assert.deepEqual(await workflow.dispatch(actor, { op }), denied('FORBIDDEN'), op);
  }
  const projectId = run.projectId;
  assert.deepEqual(await workflow.dispatch(other, { op: 'listRuns', projectId }), denied('NOT_FOUND'));
  assert.deepEqual(await workflow.dispatch(other, { op: 'createRun', projectId, mode: 'discovery', url }), denied('NOT_FOUND'));
  for (const op of ops.slice(4)) {
    const extra = op === 'pageDetail' ? { stateHash: 'a'.repeat(64) }
      : op === 'evidence' ? { filename: 'page-0001-dom.txt' } : {};
    assert.deepEqual(await workflow.dispatch(other, { op, runId: run.id, ...extra }), denied('NOT_FOUND'), op);
  }
  assert.deepEqual(await workflow.dispatch(other, { op: 'status', runId: run.id, projectId }), denied('INVALID_INPUT'));
  assert.deepEqual(await workflow.dispatch({ key: owner.key, permissions: ['*'] }, { op: 'listProjects' }), denied('FORBIDDEN'));
  assert.deepEqual(await workflow.dispatch(null, { op: 'listProjects' }), denied('FORBIDDEN'));
});

test('rejects unsupported modes, destinations, and file or actor overrides before storing a run', async t => {
  const { open } = await setup(t);
  const workflow = open();
  assert.deepEqual(await workflow.dispatch(owner, { op: 'createProject', name: '  ' }), denied('INVALID_INPUT'));
  const { id: projectId } = await value(workflow, { op: 'createProject', name: 'Library' });
  const create = { op: 'createRun', projectId, mode: 'discovery', url };
  for (const override of [
    { mode: 'automation' }, { url: 'https://example.org/' }, { url: 'http://localhost/' },
    { url: 'file:///tmp/' }, { url: 'fixture://library/#anything' }, { url: 'fixture://library' },
    { requirementsText: { filename: '/etc/passwd' } }, { requirementsFile: 'requirements.md' },
    { ownerKey: other.key }, { requirementsText: 'x'.repeat(70_000) },
  ]) {
    assert.deepEqual(await workflow.dispatch(owner, { ...create, ...override }), denied('INVALID_INPUT'));
  }
  assert.deepEqual(await value(workflow, { op: 'listRuns', projectId }), []);
  assert.deepEqual(await workflow.dispatch(owner, { op: 'constructor' }), denied('INVALID_INPUT'));
});

test('requirements-only runs accept an empty target and preserve unobserved requirements', async t => {
  const { createFixtureExecutor } = await import('../src/host/fixture-runtime.js');
  const { root, open } = await setup(t);
  const executor = createFixtureExecutor({ dataRoot: root }); // no browser executable or provider
  t.after(() => executor.close());
  const workflow = open(executor);
  const project = await value(workflow, { op: 'createProject', name: 'Requirements' });
  const create = { op: 'createRun', projectId: project.id, mode: 'requirement', url: '' };
  assert.deepEqual(await workflow.dispatch(owner, create), denied('INVALID_INPUT'));
  assert.deepEqual(await workflow.dispatch(owner, { ...create, mode: 'hybrid', requirementsText: 'Index must have a title.' }), denied('INVALID_INPUT'));
  const run = await value(workflow, { ...create, requirementsText: 'REQ-1: / contains "Library"' });
  await value(workflow, { op: 'startRun', runId: run.id });
  await nextTurn();
  assert.equal((await value(workflow, { op: 'status', runId: run.id })).status, 'completed');
  assert.deepEqual((await value(workflow, { op: 'graph', runId: run.id })).pages, []);
  const design = await value(workflow, { op: 'design', runId: run.id });
  assert.equal(design.observationStatus, 'unobserved');
  assert.equal(design.coverage.verified, 0);
  assert.equal(design.ai.status, 'unavailable');
  assert.deepEqual(await workflow.dispatch(owner, { op: 'evidence', runId: run.id, filename: 'graph.json' }), denied('NOT_FOUND'));
});

test('an explicitly approved browser case is persisted as a distinct automation run', async t => {
  const { open } = await setup(t);
  const workflow = open();
  const actor = { ...owner, permissions: [...ops, 'createAutomationRun'] };
  const { id: projectId } = await value(workflow, { op: 'createProject', name: 'Library' });
  const query = { op: 'createAutomationRun', projectId, caseId: 'library-navigation', review: 'approve-fixture-case-v1' };
  assert.deepEqual(await workflow.dispatch(owner, query), denied('FORBIDDEN'));
  assert.deepEqual(await workflow.dispatch(actor, { ...query, review: 'implicit' }), denied('INVALID_INPUT'));
  assert.deepEqual(await workflow.dispatch(actor, { ...query, caseId: 'generated-case' }), denied('INVALID_INPUT'));
  const run = await value(workflow, query, actor);
  assert.equal(run.mode, 'automation');
  assert.equal(run.caseId, 'library-navigation');
  assert.equal(run.url, url);
  assert.equal(run.status, 'created');
  assert.equal((await value(workflow, { op: 'listRuns', projectId }))[0].id, run.id);
});

test('Visual witness is confined to an owned completed run in the requested project', async t => {
  const stateHash = 'c'.repeat(64);
  let received;
  const { open } = await setup(t);
  const visual = { async dispatch(query, options) { received = await options.readCapture(); return { ok: true, value: received }; } };
  const workflow = open(noExecute, { visual });
  const a = await createRun(workflow);
  const b = await createRun(workflow);
  const scoped = { ...owner, permissions: [...ops, 'visualCreate'] };
  const query = { op: 'visualCreate', projectId: a.projectId, capture: { runId: a.id, stateHash } };
  assert.deepEqual(await workflow.dispatch(owner, query), denied('FORBIDDEN'));
  assert.deepEqual(await workflow.dispatch({ ...scoped, key: other.key }, query), denied('NOT_FOUND'));
  assert.deepEqual(await workflow.dispatch(scoped, { ...query, capture: { runId: b.id, stateHash } }), denied('NOT_FOUND'));
  assert.deepEqual(await workflow.dispatch(scoped, query), denied('NOT_READY'));
  assert.equal(received, undefined);
});

function controlledExecution() {
  const attempts = [];
  return {
    attempts,
    execute(input) {
      return new Promise((resolve, reject) => attempts.push({ input, resolve, reject }));
    },
  };
}

const result = { graph: { pages: [] }, design: {}, report: 'Synthetic report' };

test('claims an intent once across simultaneous workflow handles before invoking execute', async t => {
  const { execute, attempts } = controlledExecution();
  const { open } = await setup(t, execute);
  const first = open();
  const second = open();
  const run = await createRun(first);
  const otherRun = await createRun(first, { mode: 'hybrid' }, other);
  const request = { op: 'startRun', runId: run.id };
  const started = await Promise.all([value(first, request), value(second, request), value(first, request)]);
  assert.deepEqual(started.map(({ status, generation }) => [status, generation]), Array(3).fill(['running', 1]));
  assert.deepEqual(await second.dispatch(other, { op: 'startRun', runId: otherRun.id }), denied('BUSY'));
  assert.equal(attempts.length, 1);
  assert.deepEqual(attempts[0].input, { runId: run.id, mode: 'discovery', url, requirementsText: '', signal: attempts[0].input.signal });
  assert.equal(await value(second, { op: 'status', runId: run.id }).then(x => x.status), 'running');
  attempts[0].resolve(result);
  await nextTurn();
  assert.equal((await value(second, request)).status, 'completed');
  assert.equal(attempts.length, 1);
});

test('pause waits for cleanup, and resume claims a new generation once', async t => {
  const { execute, attempts } = controlledExecution();
  const { open } = await setup(t, execute);
  const workflow = open();
  const { id: runId } = await createRun(workflow);
  const send = op => workflow.dispatch(owner, { op, runId });
  await send('startRun');
  await nextTurn();
  const first = attempts[0];
  let paused = false;
  const pausing = send('pauseRun').then(value => { paused = true; return value; });
  await nextTurn();
  assert.equal(first.input.signal.aborted, true);
  assert.equal(paused, false);
  assert.equal((await send('status')).value.status, 'pausing');
  assert.deepEqual(await send('resumeRun'), denied('INVALID_STATE'));
  first.reject(first.input.signal.reason);
  assert.equal((await pausing).value.status, 'paused');
  assert.equal((await send('startRun')).value.status, 'paused');
  const resumed = await Promise.all([send('resumeRun'), send('resumeRun')]);
  assert.deepEqual(resumed.map(x => [x.value.status, x.value.generation]), [['running', 2], ['running', 2]]);
  assert.equal(attempts.length, 2);
  assert.notEqual(attempts[1].input.signal, first.input.signal);
  const cancelling = send('cancelRun');
  await nextTurn();
  assert.equal((await send('status')).value.status, 'cancelling');
  attempts[1].resolve(result); // A late success must not overwrite a committed cancel.
  assert.equal((await cancelling).value.status, 'cancelled');
  assert.equal((await send('cancelRun')).value.status, 'cancelled');
  assert.deepEqual(await send('resumeRun'), denied('INVALID_STATE'));
  assert.deepEqual(await send('graph'), denied('NOT_READY'));
});

test('cleanup-unconfirmed is terminal and blocks other runs without exposing ownership', async t => {
  const { execute, attempts } = controlledExecution();
  const { open } = await setup(t, execute);
  const workflow = open();
  const { id: runId } = await createRun(workflow);
  const { id: otherId } = await createRun(workflow, {}, other);
  await value(workflow, { op: 'startRun', runId });
  const pausing = workflow.dispatch(owner, { op: 'pauseRun', runId });
  await nextTurn();
  attempts[0].reject(new AggregateError([attempts[0].input.signal.reason,
    Object.assign(new Error('internal details'), { code: 'CLEANUP_UNCONFIRMED' })]));
  const terminal = (await pausing).value;
  assert.equal(terminal.status, 'cleanup-unconfirmed');
  assert.equal(terminal.code, 'CLEANUP_UNCONFIRMED');
  assert.deepEqual(await workflow.dispatch(owner, { op: 'resumeRun', runId }), denied('CLEANUP_UNCONFIRMED'));
  await workflow.close();
  const reopened = open();
  assert.deepEqual(await value(reopened, { op: 'status', runId }), terminal);
  assert.deepEqual(await reopened.dispatch(other, { op: 'startRun', runId: otherId }), denied('CLEANUP_UNCONFIRMED'));
  assert.equal(attempts.length, 1);
});

test('a stop timeout quarantines the claim and ignores late executor settlement', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { execute, attempts } = controlledExecution();
  const { open } = await setup(t, execute);
  const workflow = open();
  const { id: runId } = await createRun(workflow);
  await value(workflow, { op: 'startRun', runId });
  const pausing = workflow.dispatch(owner, { op: 'pauseRun', runId });
  assert.equal(attempts[0].input.signal.aborted, true);
  t.mock.timers.tick(30_000);
  const terminal = (await pausing).value;
  assert.equal(terminal.status, 'cleanup-unconfirmed');
  attempts[0].resolve(result);
  await nextTurn();
  assert.deepEqual(await value(workflow, { op: 'status', runId }), terminal);
  assert.deepEqual(await workflow.dispatch(owner, { op: 'resumeRun', runId }), denied('CLEANUP_UNCONFIRMED'));
});

test('closing drains the locally owned executor and records cancellation before reopening', async t => {
  const { execute, attempts } = controlledExecution();
  const { open } = await setup(t, execute);
  const workflow = open();
  const { id: runId } = await createRun(workflow);
  await value(workflow, { op: 'startRun', runId });
  let closed = false;
  const closing = workflow.close().then(() => { closed = true; });
  await nextTurn();
  assert.equal(attempts[0].input.signal.aborted, true);
  assert.equal(closed, false);
  assert.deepEqual(await workflow.dispatch(owner, { op: 'status', runId }), denied('WORKFLOW_UNAVAILABLE'));
  attempts[0].reject(attempts[0].input.signal.reason);
  await closing;
  const reopened = open();
  assert.equal((await value(reopened, { op: 'status', runId })).status, 'cancelled');
  assert.equal(attempts.length, 1);
});

test('a missing provisioned workflow database is never silently replaced', async t => {
  const { root, open } = await setup(t);
  const workflow = open();
  const run = await createRun(workflow);
  await rename(join(root, 'workflow.sqlite'), join(root, 'displaced.sqlite'));
  assert.deepEqual(await workflow.dispatch(owner, { op: 'startRun', runId: run.id }), denied('WORKFLOW_UNAVAILABLE'));
  await workflow.close();
  assert.throws(() => open(), /workflow database is missing/i);
});

test('process loss quarantines durable intent without replaying the runner', async t => {
  const { root, open } = await setup(t);
  const moduleUrl = new URL('../src/host/workflow.js', import.meta.url).href;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { openWorkflow } from ${JSON.stringify(moduleUrl)};
    const workflow = openWorkflow({ dataRoot: process.argv[1], execute: () => new Promise(() => {}) });
    const actor = ${JSON.stringify(owner)};
    const project = await workflow.dispatch(actor, { op:'createProject', name:'Worker' });
    const run = await workflow.dispatch(actor, { op:'createRun', projectId:project.value.id, mode:'discovery', url:${JSON.stringify(url)} });
    const started = await workflow.dispatch(actor, { op:'startRun', runId:run.value.id });
    console.log(JSON.stringify(started));
  `, root], { encoding: 'utf8', timeout: 5_000 });
  assert.equal(child.status, 0, child.stderr);
  const { ok, value: started } = JSON.parse(child.stdout);
  assert.equal(ok, true);
  assert.equal(started.status, 'running');
  const reopened = open();
  assert.equal((await value(reopened, { op: 'status', runId: started.id })).status, 'cleanup-unconfirmed');
  assert.deepEqual(await reopened.dispatch(owner, { op: 'startRun', runId: started.id }), denied('CLEANUP_UNCONFIRMED'));
});

async function executedResult(t, { explorerOnly = false, evidence = true } = {}) {
  const stateHash = 'a'.repeat(64);
  const body = Buffer.from('<p>Fixture Library</p>');
  const artifact = { kind: 'dom', filename: 'page-0001-dom.txt', mediaType: 'text/plain',
    sha256: createHash('sha256').update(body).digest('hex'), sizeBytes: body.length };
  const oversize = { ...artifact, filename: 'page-0002-dom.txt', sizeBytes: 8 * 1024 * 1024 + 1 };
  const page = { url, title: 'Library', stateHash, artifacts: [artifact, oversize] };
  const output = { graph: { pages: [page], states: [{ hash: stateHash }], edges: [], actions: [] },
    design: explorerOnly ? null : { testCases: [] }, report: '# Fixture report' };
  const { root, open } = await setup(t, async () => output);
  if (evidence) {
    output.evidenceDir = join(root, 'evidence');
    await mkdir(output.evidenceDir);
    await writeFile(join(output.evidenceDir, artifact.filename), body);
    await writeFile(join(output.evidenceDir, 'not-referenced.txt'), body);
    const huge = join(output.evidenceDir, oversize.filename);
    await writeFile(huge, '');
    await truncate(huge, oversize.sizeBytes);
  }
  const workflow = open();
  const { id: runId } = await createRun(workflow, { mode: explorerOnly ? 'explorer-only' : 'discovery' });
  assert.deepEqual(await workflow.dispatch(owner, { op: 'graph', runId }), denied('NOT_READY'));
  await value(workflow, { op: 'startRun', runId });
  await nextTurn();
  assert.equal((await value(workflow, { op: 'status', runId })).status, 'completed');
  await workflow.close();
  return { workflow: open(), output, runId, page, artifact, oversize, body };
}

test('reads persisted graph, design, page and report through separate permissions', async t => {
  const { workflow, output, runId, page } = await executedResult(t);
  const reader = { key: owner.key, permissions: ['status', 'graph', 'design', 'pageDetail', 'report'] };
  for (const op of ['graph', 'design', 'report']) {
    assert.deepEqual(await value(workflow, { op, runId }, reader), output[op]);
    assert.deepEqual(await workflow.dispatch(other, { op, runId }), denied('NOT_FOUND'));
  }
  assert.deepEqual(await value(workflow, { op: 'pageDetail', runId, stateHash: page.stateHash }, reader), page);
  assert.deepEqual(await workflow.dispatch(reader, { op: 'pageDetail', runId, stateHash: 'b'.repeat(64) }), denied('NOT_FOUND'));
  assert.deepEqual(await workflow.dispatch(reader, { op: 'evidence', runId, filename: 'page-0001-dom.txt' }), denied('FORBIDDEN'));
  assert.deepEqual(await workflow.dispatch(reader, { op: 'startRun', runId }), denied('FORBIDDEN'));
});

test('explorer-only persists a successful empty design', async t => {
  const { workflow, runId } = await executedResult(t, { explorerOnly: true, evidence: false });
  assert.equal(await value(workflow, { op: 'design', runId }), null);
});

test('serves only bounded, digest-matching graph artifact files without exposing disk paths', async t => {
  const { workflow, output, runId, artifact, oversize, body } = await executedResult(t);
  const read = filename => workflow.dispatch(owner, { op: 'evidence', runId, filename });
  assert.deepEqual(await read(artifact.filename), { ok: true, value: { filename: artifact.filename,
    sizeBytes: artifact.sizeBytes, sha256: artifact.sha256, mimeType: 'text/plain', base64: body.toString('base64') } });
  assert.deepEqual(await read('not-referenced.txt'), denied('NOT_FOUND'));
  assert.deepEqual(await read('../workflow.sqlite'), denied('INVALID_INPUT'));
  assert.deepEqual(await read(oversize.filename), denied('EVIDENCE_UNAVAILABLE'));
  const pathname = join(output.evidenceDir, artifact.filename);
  await writeFile(pathname, Buffer.alloc(body.length, 65));
  assert.deepEqual(await read(artifact.filename), denied('EVIDENCE_UNAVAILABLE'));
  await rm(pathname);
  await symlink(join(output.evidenceDir, 'not-referenced.txt'), pathname);
  assert.deepEqual(await read(artifact.filename), denied('EVIDENCE_UNAVAILABLE'));
  await rename(output.evidenceDir, output.evidenceDir + '-old');
  await mkdir(output.evidenceDir);
  await writeFile(pathname, body);
  assert.deepEqual(await read(artifact.filename), denied('EVIDENCE_UNAVAILABLE'));
});
