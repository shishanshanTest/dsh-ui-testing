import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { BrowserManager } from '../src/browser/manager.js';
import { createEvidenceStore } from '../src/explorer/evidence.js';

const automation = () => import('../src/automation/index.js');
const home = 'http://127.0.0.1:43123/';
const catalog = home + 'catalog.html';
const scope = { allowedUrls: [home, catalog] };
const expectedBasis = { type: 'human-review', reference: 'review-1' };
const menu = { kind: 'expand-menu', label: 'More navigation' };
const absent = { phase: 'before', field: 'dom', operator: 'not-contains', text: 'a: Help desk' };
const present = { phase: 'after', field: 'dom', operator: 'contains', text: 'a: Help desk' };
const title = { phase: 'before', field: 'title', operator: 'equals', text: 'Catalog' };
const homeStep = { pathname: '/', action: menu, assertions: [absent, present] };
const catalogStep = { pathname: '/catalog.html', assertions: [title] };
function reviewed(steps = [homeStep, catalogStep]) {
  return structuredClone({ id: 'menu-regression', version: 1, status: 'approved', expectedBasis, steps });
}

const designError = { code: 'AUTOMATION_DESIGN', category: 'design' };

test('compiles approved exact paths into a reusable immutable case without retaining caller input', async () => {
  const { compileAutomationCase } = await automation();
  const input = reviewed();
  const program = compileAutomationCase(input, scope);
  input.steps[0].action.label = 'Different label';
  input.expectedBasis.reference = 'different review';
  assert.deepEqual(program, compileAutomationCase(reviewed(), scope));
  assert.deepEqual(program.steps.map(step => step.url), [home, catalog]);
  assert.deepEqual(program.steps[0].action, menu);
  assert.deepEqual(program.expectedBasis, expectedBasis);
  assert.throws(() => { program.steps[0].assertions[0].text = 'new expectation'; }, TypeError);
  assert.throws(() => { program.steps[0].action.label = 'new target'; }, TypeError);
});

test('rejects implicit approval and unresolved expectation provenance', async () => {
  const { compileAutomationCase } = await automation();
  for (const patch of [
    { status: 'candidate' }, { status: 'provided' }, { status: undefined }, { version: 0 },
    { expectedBasis: undefined }, { expectedBasis: { type: 'pending-confirmation', reference: 'review-1' } },
    { expectedBasis: { type: 'human-review', reference: ' ' } },
  ]) assert.throws(() => compileAutomationCase({ ...reviewed(), ...patch }, scope), designError);
  const provided = { type: 'provided-requirement', reference: 'REQ-1' };
  assert.deepEqual(compileAutomationCase({ ...reviewed(), expectedBasis: provided }, scope).expectedBasis, provided);
});

test('rejects unauthorized or noncanonical navigation and dishonest assertion/action DSLs', async () => {
  const { compileAutomationCase } = await automation();
  for (const pathname of ['/help.html', '//127.0.0.1:43123/', '/x/../', '/?token=secret', '/#open', home]) {
    assert.throws(() => compileAutomationCase(reviewed([{ ...homeStep, pathname }]), scope), designError);
  }
  for (const allowedUrls of [[], ['http://example.test/'], [home, 'http://127.0.0.1:43124/'], [home + '?token=secret']]) {
    assert.throws(() => compileAutomationCase(reviewed(), { allowedUrls }), designError);
  }
  for (const step of [
    { ...homeStep, script: 'void 0' }, { ...homeStep, action: { kind: 'submit', label: 'Send' } },
    { ...homeStep, action: { ...menu, selector: '#any' } }, { ...homeStep, action: { ...menu, label: ' ' } },
    { ...homeStep, assertions: [{ ...absent, operator: 'matches' }] },
    { ...homeStep, assertions: [{ ...absent, text: '' }] },
    { ...catalogStep, assertions: [present] }, { ...catalogStep, assertions: [] },
    { ...homeStep, assertions: Array(9).fill(absent) }, { ...homeStep, assertions: [{ ...absent, text: 'a'.repeat(513) }] },
  ]) assert.throws(() => compileAutomationCase(reviewed([step]), scope), designError);
  assert.throws(() => compileAutomationCase(reviewed(Array(21).fill(homeStep)), scope), designError);
  const deceptive = reviewed();
  Object.defineProperty(deceptive.steps[0], 'pathname', { get() { assert.fail('accessor was evaluated'); } });
  assert.throws(() => compileAutomationCase(deceptive, scope), designError);
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4/x8AAwAB//wl3FEAAAAASUVORK5CYII=', 'base64');
const snapshots = (url, rest = {}) => ({ url, title: 'Community Library', dom: 'h1: Community Library',
  accessibility: '- heading "Community Library"', controls: [], links: [], png, ...rest });
const opened = (rest = {}) => ({ ...snapshots(home, { dom: 'h1: Community Library\na: Help desk' }),
  before: snapshots(home), actions: [menu], ...rest });
function browser(observe, close = async () => ({ confirmed: true })) {
  return new BrowserManager({ async open() { return { observe, close }; } });
}
async function evidenceStore(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'automation-test-'));
  t.after(async () => {
    assert.equal(resolve(root), root);
    await rm(root, { recursive: true, force: true });
  });
  return createEvidenceStore(root);
}
async function run(t, manager, input = reviewed(), options = {}) {
  const { compileAutomationCase, executeAutomation } = await automation();
  const evidence = options.evidence ?? await evidenceStore(t);
  const result = await executeAutomation({ program: compileAutomationCase(input, scope), manager, evidence, signal: options.signal });
  return { result, evidence };
}

test('executes only compiled exact actions in order and binds each assertion to verified evidence', async t => {
  const observed = [];
  const manager = browser(async (url, { signal, ...request }) => {
    assert.equal(signal.aborted, false);
    observed.push([url, request]);
    return url === home ? opened() : snapshots(catalog, { title: '  Catalog  ' });
  });
  const { result, evidence } = await run(t, manager);
  assert.deepEqual(observed, [[home, { actionLimit: 1, actionTarget: menu }], [catalog, { actionLimit: 0 }]]);
  assert.equal(manager.status().state, 'idle');
  assert.equal(result.status, 'passed');
  assert.equal(result.category, null);
  assert.equal(result.evidenceCommitted, true);
  assert.deepEqual(result.expectedBasis, expectedBasis);
  assert.deepEqual(result.pages.map(page => [page.url, page.phase]), [[home, 'before'], [home, 'after'], [catalog, 'before']]);
  assert.notEqual(result.pages[0].stateHash, result.pages[1].stateHash);
  assert.deepEqual(result.steps[0].assertions.map(row => [row.status, row.evidenceRef.kind, row.evidenceRef.filename]), [
    ['passed', 'dom', 'page-0001-dom.txt'], ['passed', 'dom', 'page-0002-dom.txt'],
  ]);
  assert.deepEqual(result.steps[1].assertions[0].evidenceRef, { url: catalog, stateHash: result.pages[2].stateHash, kind: 'title' });
  const index = JSON.parse(await readFile(join(evidence.runDirectory, 'result.json'), 'utf8'));
  assert.deepEqual(index.pages.map(page => page.stateHash), result.pages.map(page => page.stateHash));
  await evidence.verifyPngEvidence();
  const repeated = (await run(t, manager)).result;
  assert.deepEqual(repeated, result);
});

test('classifies literal mismatches as product differences and does not execute later steps', async t => {
  const visited = [];
  const manager = browser(async url => {
    visited.push(url);
    return opened({ dom: 'h1: Community Library\na: Help Desk' });
  });
  const { result, evidence } = await run(t, manager);
  assert.deepEqual(visited, [home]);
  assert.equal(result.status, 'failed');
  assert.equal(result.category, 'product-difference');
  assert.deepEqual(result.steps.map(step => step.status), ['failed', 'not-run']);
  assert.equal(result.steps[0].assertions[1].status, 'failed');
  assert.equal(result.steps[0].assertions[1].text, 'a: Help desk');
  assert.equal(result.steps[0].assertions[1].evidenceRef.filename, 'page-0002-dom.txt');
  await evidence.verifyPngEvidence();
});

test('reports an unresolved action target as locator rather than running after assertions on the wrong state', async t => {
  const manager = browser(async () => snapshots(home, { candidates: [{ kind: 'expand-menu', label: 'Different menu' }] }));
  const { result, evidence } = await run(t, manager);
  assert.equal(result.category, 'locator');
  assert.deepEqual(result.steps[0].assertions.map(row => row.status), ['passed', 'not-run']);
  assert.deepEqual(result.pages.map(page => page.phase), ['before']);
  await evidence.verifyPngEvidence();
});

test('classifies wrong URL or mismatched action observations as environment without writing misleading evidence', async t => {
  for (const observed of [snapshots(catalog), opened({ actions: [{ ...menu, label: 'Other' }] }),
    opened({ before: snapshots(catalog) }), { ...snapshots(home), actions: [menu] }, opened({ before: null })]) {
    const manager = browser(async () => observed);
    const { result, evidence } = await run(t, manager);
    assert.equal(result.category, 'environment');
    assert.equal(result.reason, 'invalid-observation');
    assert.deepEqual(result.pages, []);
    assert.equal(manager.status().state, 'idle');
    await evidence.verifyPngEvidence();
  }
});

test('records evidence failures as environment and never reports unsupported success', async t => {
  const manager = browser(async () => opened({ png: new Uint8Array() }));
  const { result, evidence } = await run(t, manager);
  assert.equal(result.category, 'environment');
  assert.equal(result.reason, 'evidence-capture-failed');
  assert.deepEqual(result.pages.map(page => page.phase), ['before']);
  assert.deepEqual(result.steps[0].assertions.map(row => row.status), ['passed', 'not-run']);
  await evidence.verifyPngEvidence();
  const brokenCommit = (await run(t, browser(async () => opened()), reviewed([homeStep]), { evidence: {
    writeObservation: evidence.writeObservation,
    async writeResult() { throw new Error('index unavailable'); },
  } })).result;
  assert.equal(brokenCommit.category, 'environment');
  assert.equal(brokenCommit.reason, 'evidence-commit-failed');
  assert.equal(brokenCommit.evidenceCommitted, false);
  assert.deepEqual(brokenCommit.pages, []);
});

test('does not acquire a browser for a forged or deserialized program', async t => {
  const { compileAutomationCase, executeAutomation } = await automation();
  const program = structuredClone(compileAutomationCase(reviewed(), scope));
  await assert.rejects(executeAutomation({ program, manager: { acquire() { assert.fail('lease acquired'); } },
    evidence: await evidenceStore(t) }), designError);
});

test('does not convert cancellation into a verdict or publish evidence before owned cleanup completes', async t => {
  const controller = new AbortController();
  const entered = Promise.withResolvers();
  const closing = Promise.withResolvers();
  const allowClose = Promise.withResolvers();
  const manager = browser(async (_url, { signal }) => {
    entered.resolve();
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    signal.throwIfAborted();
  }, async () => {
    closing.resolve();
    await allowClose.promise;
    return { confirmed: true };
  });
  const evidence = await evidenceStore(t);
  const outcome = run(t, manager, reviewed(), { signal: controller.signal, evidence });
  // Observe rejection immediately so a missing/broken executor fails rather than leaving the test waiting.
  await Promise.race([entered.promise, outcome]);
  let settled = false;
  const observed = outcome.finally(() => { settled = true; });
  const expectsCancel = assert.rejects(observed, error => error === controller.signal.reason);
  controller.abort(new Error('stop here'));
  await closing.promise;
  try {
    await new Promise(setImmediate);
    assert.equal(settled, false);
    assert.equal(manager.status().state, 'closing');
    await assert.rejects(readFile(join(evidence.runDirectory, 'result.json')), { code: 'ENOENT' });
  } finally { allowClose.resolve(); }
  await expectsCancel;
  assert.equal(manager.status().state, 'idle');
});

test('preserves manager quarantine and the observation failure when cleanup is unconfirmed', async t => {
  const observationError = new Error('owned adapter disconnected');
  const manager = browser(async () => { throw observationError; }, async () => ({ confirmed: false }));
  const evidence = await evidenceStore(t);
  await assert.rejects(run(t, manager, reviewed(), { evidence }), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.errors[0], observationError);
    assert.equal(error.errors[1].code, 'CLEANUP_UNCONFIRMED');
    return true;
  });
  assert.equal(manager.status().state, 'cleanup-unconfirmed');
  await assert.rejects(readFile(join(evidence.runDirectory, 'result.json')), { code: 'ENOENT' });
  await assert.rejects(run(t, manager, reviewed(), { evidence }), { code: 'CLEANUP_UNCONFIRMED' });
});

test('retains cancellation alongside a prior observation error if cleanup also fails', async t => {
  const controller = new AbortController();
  const closing = Promise.withResolvers();
  const finishClose = Promise.withResolvers();
  const observationError = new Error('observer unavailable');
  const manager = browser(async () => { throw observationError; }, async () => {
    closing.resolve();
    await finishClose.promise;
    return { confirmed: false };
  });
  const outcome = run(t, manager, reviewed(), { signal: controller.signal });
  await Promise.race([closing.promise, outcome]);
  controller.abort(new Error('stop while closing'));
  finishClose.resolve();
  await assert.rejects(outcome, error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors.slice(0, 2), [observationError, controller.signal.reason]);
    assert.equal(error.errors[2].code, 'CLEANUP_UNCONFIRMED');
    return true;
  });
});

test('joins in-flight acquisition on cancellation and releases it without observing a page', async t => {
  const controller = new AbortController();
  const opening = Promise.withResolvers();
  const finishOpen = Promise.withResolvers();
  let visits = 0, closes = 0;
  const manager = new BrowserManager({ async open() {
    opening.resolve();
    await finishOpen.promise;
    return {
      async observe() { visits++; return opened(); },
      async close() { closes++; return { confirmed: true }; },
    };
  } });
  const evidence = await evidenceStore(t);
  const outcome = run(t, manager, reviewed(), { signal: controller.signal, evidence });
  await Promise.race([opening.promise, outcome]);
  let settled = false;
  const expectsCancel = assert.rejects(outcome.finally(() => { settled = true; }), error => error === controller.signal.reason);
  controller.abort();
  try {
    await new Promise(setImmediate);
    assert.equal(settled, false);
    assert.equal(manager.status().state, 'acquiring');
  } finally { finishOpen.resolve(); }
  await expectsCancel;
  assert.equal(visits, 0);
  assert.equal(closes, 1);
  assert.equal(manager.status().state, 'idle');
  await assert.rejects(readFile(join(evidence.runDirectory, 'result.json')), { code: 'ENOENT' });
});

test('a browser acquisition failure with confirmed rollback reports environment', async t => {
  const manager = new BrowserManager({ async open() {
    throw Object.assign(new Error('runtime unavailable'), { cleanupConfirmed: true });
  } });
  const { result, evidence } = await run(t, manager);
  assert.equal(result.category, 'environment');
  assert.equal(result.reason, 'lease-acquisition-failed');
  assert.deepEqual(result.steps.map(step => step.status), ['not-run', 'not-run']);
  assert.equal(manager.status().state, 'idle');
  await evidence.verifyPngEvidence();
});
