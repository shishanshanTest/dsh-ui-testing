import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createClientPlugin } from '../src/client/plugin.js';
import contribution, { parseOverview, workflowDescriptor } from '../src/shared/remote.js';

const entry = import.meta.resolve('dsh-ui-testing/client');
function loadClient(hooks = {}) {
  let module;
  const React = {
    createElement: (type, props, ...children) => ({type, props, children}),
    useState: initial => [initial, () => {}],
    useEffect: () => {},
    ...hooks,
  };
  vm.runInNewContext(fs.readFileSync(new URL(entry), 'utf8'), { AbortController, window: { __ModuleLoader__: { load: value => { module = value; } } } });
  assert.equal(module.id, 'dsh-ui-testing');
  return module.factory(name => { assert.equal(name, 'react'); return React; });
}

// Only the host facilities are faked. The shipped browser factory and all its registration code are real.
function harness({ mount, failSlot, overview, workflow } = {}) {
  const slots = new Map();
  const effects = [];
  let unmounts = 0;
  const namespaces = new Set();
  const translations = new Map();
  const ctx = {
    effect(apply) { const completion = Promise.resolve().then(apply); effects.push(completion); return async () => (await completion)?.(); },
    get(name) {
      if (!namespaces.has(name)) return;
      if (name === 'remote.uiTesting') return { overview };
      if (name === 'remote.uiTestingWorkflow') return { workflow };
    },
    inject(deps, callback) {
      const [namespace] = deps;
      assert.equal(deps.length, 1);
      assert.ok(['remote.uiTesting', 'remote.uiTestingWorkflow'].includes(namespace));
      assert.equal(namespaces.has(namespace), true, 'namespace injection happens after mounting');
      const cleanups = [];
      try { callback({ ...ctx, effect: apply => { cleanups.push(apply()); } }); }
      catch (error) { return Object.assign(Promise.reject(error), { dispose: async () => {} }); }
      return Object.assign(Promise.resolve(), { dispose: async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); } });
    },
    slots: {
      inject(name, callback) { assert.ok(['main', 'sidebar.panellist'].includes(name)); return callback(); },
      register(options, component) {
        if (options.name === failSlot) throw new Error('simulated slot failure');
        const key = `${options.name}:${options.key ?? options.id}`;
        assert.equal(slots.has(key), false, 'duplicate contribution');
        slots.set(key, {options, component});
        return () => { slots.delete(key); };
      },
    },
    locale: {
      register(name, dictionary) { translations.set(name, dictionary); return () => { translations.delete(name); }; },
      bind(name) { return key => translations.get(name)?.en[key] ?? key; },
    },
    remote: {
      async $mount(contribution) {
        const isWorkflow = typeof workflow === 'function' && contribution.package === 'dsh-ui-testing-workflow';
        assert.equal(contribution.package, isWorkflow ? 'dsh-ui-testing-workflow' : 'dsh-ui-testing');
        assert.equal(contribution.descriptors.length, 1);
        assert.equal(contribution.descriptors[0].method, isWorkflow ? 'workflow' : 'overview');
        const namespace = `remote.${isWorkflow ? 'uiTestingWorkflow' : 'uiTesting'}`;
        await mount?.();
        namespaces.add(namespace);
        return async () => { namespaces.delete(namespace); unmounts++; };
      },
    },
    async dispose() {
      for (const effect of effects.toReversed()) { const cleanup = await effect; await cleanup?.(); }
    },
  };
  return { ctx, slots, translations, unmounts: () => unmounts };
}

test('registers_one_panel and the sidebar uses the matching main key', async () => {
  const plugin = loadClient();
  assert.deepEqual(Array.from(plugin.inject), ['remote', 'slots', 'locale']);
  const mock = harness();
  await plugin.apply(mock.ctx);
  assert.deepEqual([...mock.slots.keys()].sort(), ['main:ui-testing', 'sidebar.panellist:ui-testing']);
  const sidebar = mock.slots.get('sidebar.panellist:ui-testing');
  assert.equal(sidebar.options.label(), 'UI Testing');
  const view = mock.slots.get('main:ui-testing').component();
  assert.equal(view.type, 'section');
  await mock.ctx.dispose();
  assert.equal(mock.slots.size, 0);
  assert.equal(mock.translations.size, 0);
  assert.equal(mock.unmounts(), 1);
});

test('unmount while contribution mounts leaves no registration and releases the late mount', async () => {
  const plugin = loadClient();
  const gate = Promise.withResolvers();
  const mock = harness({mount: () => gate.promise});
  const install = plugin.apply(mock.ctx);
  await setImmediate();
  const closing = mock.ctx.dispose();
  gate.resolve();
  await Promise.all([install, closing]);
  assert.equal(mock.slots.size, 0);
  assert.equal(mock.unmounts(), 1);
});

test('mount failure rejects without leaving visible slots or locale resources', async () => {
  const plugin = loadClient();
  const mock = harness({ mount: () => { throw new Error('mount refused'); } });
  await assert.rejects(plugin.apply(mock.ctx), /mount refused/);
  assert.equal(mock.slots.size, 0);
  assert.equal(mock.translations.size, 0);
});

test('detached Workbench cannot start a later request or publish a late result', async () => {
  let effect;
  let writes = [];
  const plugin = loadClient({ useEffect: setup => { effect = setup; }, useState: initial => [initial, value => writes.push(value)] });
  const pending = Promise.withResolvers();
  const calls = [];
  const mock = harness({ overview: (query, signal) => { calls.push({ query, signal }); return pending.promise; } });
  await plugin.apply(mock.ctx);
  mock.slots.get('main:ui-testing').component();
  const cleanup = effect();
  await setImmediate();
  assert.deepEqual(structuredClone(calls[0].query), { schemaVersion: 1 });
  cleanup();
  assert.equal(calls[0].signal.aborted, true);
  pending.resolve({ ok:true, value:{ ok:true, value:{ schemaVersion:1, blocked:true } } });
  await setImmediate();
  assert.deepEqual(writes, []);
  const abortBeforeDispatch = effect();
  abortBeforeDispatch();
  await setImmediate();
  assert.equal(calls.length, 1);
  await mock.ctx.dispose();
});

test('overview reports success, refusal and transport or shape errors separately', async () => {
  for (const [reply, state] of [
    [{ok:true,value:{ok:true,value:{schemaVersion:1,blocked:true}}}, 'ready'],
    [{ok:true,value:{ok:false,code:'FORBIDDEN'}}, 'forbidden'],
    [{ok:false}, 'unavailable'],
    [{ok:true,value:{ok:true,value:{schemaVersion:1,blocked:false}}}, 'unavailable'],
  ]) {
    let setup;
    const writes = [];
    const plugin = loadClient({ useEffect: callback => { setup = callback; }, useState: initial => [initial, value => writes.push(value)] });
    const mock = harness({ overview: async () => reply });
    await plugin.apply(mock.ctx);
    mock.slots.get('main:ui-testing').component();
    const cleanup = setup();
    await setImmediate();
    assert.deepEqual(writes, [state]);
    cleanup();
    await mock.ctx.dispose();
  }
});

test('partial slot registration is rolled back before returning failure', async () => {
  const plugin = loadClient();
  const mock = harness({ failSlot: 'sidebar.panellist' });
  await assert.rejects(plugin.apply(mock.ctx), /simulated slot failure/);
  assert.equal(mock.slots.size, 0);
  assert.equal(mock.translations.size, 0);
  assert.equal(mock.unmounts(), 1);
});

// Use the source factory so the same contracts work before the lazy bundle is rebuilt.
async function workflowPanel(t, dispatch) {
  const ok = value => ({ ok: true, value: { ok: true, value } });
  const calls = [];
  const frames = new Map();
  const blobs = new Map();
  let blobId = 0;
  let current;
  let changed = true;
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const hook = current.hooks[current.index++] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [hook.value, update => {
        const value = typeof update === 'function' ? update(hook.value) : update;
        if (!Object.is(value, hook.value)) { hook.value = value; changed = true; }
      }];
    },
    useRef(initial) { return current.hooks[current.index++] ??= { current: initial }; },
    useMemo(calculate, deps) {
      const i = current.index++;
      const previous = current.hooks[i];
      if (previous?.deps.length === deps.length && deps.every((value, j) => Object.is(value, previous.deps[j]))) return previous.value;
      const value = calculate();
      current.hooks[i] = { deps, value };
      return value;
    },
    useEffect(setup, deps) {
      const i = current.index++;
      const previous = current.hooks[i];
      if (previous?.deps.length === deps.length && deps.every((value, j) => Object.is(value, previous.deps[j]))) return;
      const hook = current.hooks[i] = { deps, cleanup: previous?.cleanup };
      current.effects.push(() => { hook.cleanup?.(); hook.cleanup = setup(); });
    },
  };
  function draw(node, path, seen) {
    if (Array.isArray(node)) return node.map((child, index) => draw(child, `${path}.${index}`, seen));
    if (!node?.type) return node;
    if (typeof node.type !== 'function') return { ...node, children: draw(node.children, path, seen) };
    const key = `${path}:${node.type.name}:${node.props.key ?? ''}`;
    if (!frames.has(key)) frames.set(key, { hooks: [] });
    const frame = frames.get(key);
    seen.add(key);
    Object.assign(frame, { index: 0, effects: [] });
    current = frame;
    return draw(node.type(node.props), key, seen);
  }
  const mock = harness({
    overview: async () => ok({ schemaVersion: 1, blocked: true, workflowVersion: 1 }),
    async workflow(query, signal) {
      assert.ok(signal instanceof AbortSignal);
      calls.push(structuredClone(query));
      return ok(await dispatch(query));
    },
  });
  const en = JSON.parse(fs.readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'));
  const createPlugin = vm.runInNewContext(`(${createClientPlugin.toString()})`, {
    AbortController, TextEncoder, TextDecoder, setTimeout, clearTimeout, atob, Blob,
    URL: { createObjectURL(blob) { const url = `blob:test-${++blobId}`; blobs.set(url, blob); return url; },
      revokeObjectURL(url) { blobs.delete(url); } },
  });
  const plugin = createPlugin(React, contribution, { en }, parseOverview,
    { package: 'dsh-ui-testing-workflow', descriptors: [workflowDescriptor] });
  await plugin.apply(mock.ctx);
  const root = mock.slots.get('main:ui-testing').component;
  let output;
  const cleanup = frame => { for (const hook of frame.hooks) hook.cleanup?.(); };
  const unmount = () => { for (const frame of frames.values()) cleanup(frame); frames.clear(); };
  t.after(async () => { unmount(); await mock.ctx.dispose(); });
  async function flush() {
    for (let i = 0; i < 12; i++) {
      if (changed) {
        changed = false;
        const seen = new Set();
        output = draw(React.createElement(root), 'root', seen);
        for (const [key, frame] of frames) {
          if (seen.has(key)) for (const effect of frame.effects) effect();
          else { cleanup(frame); frames.delete(key); }
        }
      }
      await setImmediate();
      if (!changed) return;
    }
    assert.fail('Client did not settle');
  }
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    return node?.type ? [node, ...nodes(node.children)] : [];
  }
  function text(node) {
    if (Array.isArray(node)) return node.map(text).join(' ');
    if (node?.type) return text(node.children);
    return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
  }
  function get(type, filter = () => true) {
    const match = nodes(output).find(node => node.type === type && filter(node));
    assert.ok(match, `missing ${type}: ${text(output)}`);
    return match;
  }
  await flush();
  return { calls, blobs, unmount, get, text: (node = output) => text(node), nodes: () => nodes(output),
    async change(node, value) { node.props.onChange({ target: { value }, currentTarget: { value } }); await flush(); },
    async click(label) { get('button', node => text(node) === label).props.onClick(); await flush(); },
    async openTask(predicate = () => true) { get('button', node => node.props.className === 'uit-task-row' && predicate(text(node))).props.onClick(); await flush(); },
    async chooseMode(value) { get('input', node => node.props.type === 'radio' && node.props.value === value).props.onChange(); await flush(); },
    async submitTask() { get('form', node => node.props.id === 'uit-new-run-form').props.onSubmit({ preventDefault(){} }); await flush(); } };
}

const project = { id: 'p1', name: 'Library' };
const run = { id: 'r1', projectId: project.id, mode: 'requirement', url: '', requirementsText: 'Catalog is visible', status: 'created' };

function workflowData(current, result, graph = { status: 'unobserved', pages: [], edges: [], actions: [], unexplored: [] }) {
  return ({ op }) => {
    if (op === 'listProjects') return [project];
    if (op === 'listRuns') return [current];
    if (op === 'status' || op === 'createRun') return current;
    if (op === 'graph') return graph;
    if (op === 'design') return result;
    assert.fail(`Unexpected workflow operation: ${op}`);
  };
}

test('requires nonblank text before creating a requirement run with an empty target', async t => {
  const ui = await workflowPanel(t, workflowData(run));
  assert.equal(ui.nodes().some(node => node.type === 'dialog'), false);
  await ui.click('New task');
  await ui.chooseMode('requirements-only');
  const create = () => ui.get('button', node => ui.text(node) === 'Save design task');
  assert.equal(ui.nodes().some(node => node.type === 'input' && node.props.inputMode === 'url'), false);
  assert.equal(create().props.disabled, true);
  await ui.change(ui.get('textarea'), '  \n  ');
  await ui.submitTask();
  assert.equal(ui.calls.some(call => call.op === 'createRun'), false);
  await ui.change(ui.get('textarea'), run.requirementsText);
  assert.equal(create().props.disabled, false);
  await ui.submitTask();
  assert.deepEqual(ui.calls.find(call => call.op === 'createRun'), {
    op: 'createRun', projectId: 'p1', mode: 'requirement', url: '', requirementsText: 'Catalog is visible',
  });
  assert.equal(ui.calls.some(call => call.op === 'startRun'), false);
});

test('unobserved results do not claim exploration; AI suggestions retain pending status and traceable sources', async t => {
  const refs = [{ kind: 'requirement', requirementId: 'CAT', line: 1 }, { kind: 'requirement-text', line: 2 }, { kind: 'observation', findingId: 'observation-3' }];
  const design = { coverage: { status: 'applicable', total: 1, mapped: 0, verified: 0, conform: 0, difference: 0, unverified: 1 },
    ai: { status: 'generated', analyst: { notes: [{ text: 'Check role assumptions', sourceRefs: refs, confirmation: 'pending' }] },
      reviewer: { questions: [{ text: 'Which roles may view it?', sourceRefs: refs, confirmation: 'pending' }] },
      testCases: [{ id: 'ai-case-1', title: 'Inspect the catalog', sourceRefs: refs, status: 'candidate', confirmation: 'pending',
        steps: ['Open the catalog'], expected: null, proposedExpectedResult: '<b>The catalog appears</b>' }] } };
  const ui = await workflowPanel(t, workflowData({ ...run, status: 'completed' }, design));
  await ui.openTask();
  assert.equal(ui.get('button', node => ui.text(node) === 'Requirements').props['aria-selected'], true);
  await ui.click('Explore');
  assert.match(ui.text(), /No browser was opened/);
  assert.doesNotMatch(ui.text(), /Exploration recorded/);
  await ui.click('Requirements');
  assert.match(ui.text(), /Verified.*0 \/ 1/);
  assert.match(ui.text(), /Check role assumptions.*Which roles may view it/s);
  await ui.click('Test points & cases');
  assert.match(ui.text(), /AI suggestions generated/);
  const candidate = ui.get('section', node => node.props.className === 'uit-design-detail');
  assert.match(ui.text(candidate), /Expected behavior needs confirmation/);
  assert.match(ui.text(candidate), /Proposed expected result.*<b>The catalog appears<\/b>/s);
  assert.match(ui.text(candidate), /CAT.*Line 1.*Line 2.*observation-3/s);
  assert.equal(ui.nodes().some(node => node.type === 'b' || node.props.dangerouslySetInnerHTML), false);
  assert.match(ui.text(), /Check role assumptions.*Which roles may view it/s);
});

test('AI failure keeps deterministic designs visible without revealing provider error details', async t => {
  const ui = await workflowPanel(t, workflowData({ ...run, status: 'completed' }, {
    ai: { status: 'failed', code: 'MODEL_OUTPUT_INVALID', testCases: [] },
    testCases: [{ id: 'template-1', title: 'Clarify role expectations', confirmation: 'pending' }],
  }));
  await ui.openTask();
  await ui.click('Test points & cases');
  assert.match(ui.text(), /AI suggestions could not be generated/);
  assert.match(ui.text(), /Clarify role expectations/);
  assert.doesNotMatch(ui.text(), /MODEL_OUTPUT_INVALID/);
});

test('paused browser runs describe resuming from the entry instead of from a checkpoint', async t => {
  const ui = await workflowPanel(t, workflowData({ ...run, mode: 'discovery', url: 'fixture://library/', status: 'paused' }));
  await ui.openTask();
  assert.equal(ui.get('button', node => ui.text(node) === 'Resume run').props.disabled, false);
  assert.match(ui.text(), /[Rr]estarts.*entry.*not.*checkpoint/);
});

test('only canonical local or packaged HTML targets are submitted as exact Host inputs', async t => {
  let next = 0;
  const ui = await workflowPanel(t, query => {
    if (query.op === 'createRun') return { ...run, id: `target-${++next}`, mode: query.mode, url: query.url };
    if (query.op === 'status') return { ...run, id: query.runId };
    return workflowData(run)(query);
  });
  await ui.click('New task');
  const kind = () => ui.get('select', node => node.children.flat().some(option => option?.props?.value === 'loopback'));
  const target = () => ui.get('input', node => node.props.inputMode === 'url');
  const create = () => ui.get('button', node => ui.text(node) === 'Save exploration task');
  for (const value of ['http://127.0.0.1:5071/catalog.html', 'html://review-site/catalog.html']) {
    await ui.change(kind(), value.startsWith('html:') ? 'html' : 'loopback');
    await ui.change(target(), value);
    assert.equal(create().props.disabled, false, value);
    await ui.submitTask();
    await ui.click('Back to tasks');
    await ui.click('New task');
  }
  for (const value of ['http://localhost:5071/', 'http://127.0.0.1:80/', 'http://127.0.0.1:05071/', 'http://127.0.0.1:65536/',
    'http://127.0.0.1:5071', 'http://127.0.0.1:5071/../index.html', 'http://127.0.0.1:5071/?param=1',
    'http://user@127.0.0.1:5071/', 'html://UPPER/', 'html://sample/a%2fb', 'html://sample/#hash', 'file:///tmp/index.html',
    'http://example.com:8000/index.html', ' https://127.0.0.1:5071/', ' http://127.0.0.1:5071/']) {
    await ui.change(kind(), value.startsWith('html:') ? 'html' : 'loopback');
    await ui.change(target(), value);
    assert.equal(create().props.disabled, true, value);
    await ui.submitTask();
  }
  assert.deepEqual(ui.calls.filter(row => row.op === 'createRun').map(row => row.url),
    ['http://127.0.0.1:5071/catalog.html', 'html://review-site/catalog.html']);
});

test('automation requires explicit review of a fixed fixture case and creates without starting', async t => {
  const automation = { ...run, id: 'autom1', mode: 'automation', caseId: 'library-navigation-negative' };
  const ui = await workflowPanel(t, query => {
    if (query.op === 'createAutomationRun') return automation;
    if (query.op === 'status' && query.runId === automation.id) return automation;
    return workflowData(run)(query);
  });
  await ui.click('New task');
  await ui.chooseMode('automation');
  const choose = ui.get('select', node => node.children.flat().some(child => child?.props?.value === 'library-navigation-negative'));
  const approve = () => ui.get('button', node => ui.text(node) === 'Approve and create automation run');
  assert.match(ui.text(), /Community Library.*not contain.*a: Help desk.*More navigation.*contains.*a: Help desk/s);
  await ui.change(choose, 'library-navigation-negative');
  assert.match(ui.text(), /More navigation.*contains.*a: Archives desk/s);
  assert.match(ui.text(), /intentionally expected to fail/i);
  assert.equal(ui.calls.some(row => row.op === 'createAutomationRun' || row.op === 'startRun'), false);
  assert.equal(approve().props.disabled, false);
  assert.equal(approve().props.form, 'uit-new-run-form');
  await ui.submitTask();
  assert.deepEqual(ui.calls.find(row => row.op === 'createAutomationRun'), { op: 'createAutomationRun', projectId: 'p1',
    caseId: 'library-navigation-negative', review: 'approve-fixture-case-v1' });
  assert.equal(ui.calls.some(row => row.op === 'startRun'), false);
  assert.ok(ui.get('button', node => ['Start run','Start exploration','Analyze and generate design'].includes(ui.text(node))));
});

test('completed automation distinguishes failed and unrun assertions and opens referenced page details', async t => {
  const automation = { ...run, id: 'autom2', mode: 'automation', caseId: 'library-navigation-negative', status: 'completed' };
  const page = { title: 'Fixture after action', stateHash: 'b'.repeat(64), url: 'http://127.0.0.1:5071/',
    artifacts: [{ kind: 'dom', filename: 'page-0002-dom.txt' }] };
  const ui = await workflowPanel(t, query => {
    if (query.op === 'pageDetail') return page;
    return workflowData(automation, null, { status: 'failed', pages: [page], automation: { status: 'failed',
      category: 'product-difference', reason: 'assertion-mismatch', caseId: automation.caseId, caseVersion: 1,
      steps: [{ index: 1, pathname: '/', status: 'failed', assertions: [
        { status: 'passed', phase: 'before', field: 'title', operator: 'equals', text: 'Community Library' },
        { status: 'failed', phase: 'after', field: 'dom', operator: 'contains', text: 'a: Archives desk', evidenceRef: { stateHash: page.stateHash } },
        { status: 'not-run', phase: 'after', field: 'dom', operator: 'contains', text: 'not checked' },
      ] }] } })(query);
  });
  await ui.openTask();
  assert.match(ui.text(), /Automation failed.*Product difference.*Assertion mismatch/s);
  assert.match(ui.text(), /Passed.*Community Library.*Failed.*a: Archives desk.*Not run.*not checked/s);
  assert.doesNotMatch(ui.text(), /Exploration recorded|Requirement coverage/);
  assert.equal(ui.calls.some(row => row.op === 'design'), false);
  await ui.click('Open assertion evidence');
  assert.equal(ui.get('button', node => node.props.role === 'tab' && ui.text(node) === 'Explore').props['aria-selected'], true);
  assert.ok(ui.get('button', node => ui.text(node) === 'page-0002-dom.txt'));
});

const visualState = 'c'.repeat(64);
const visualRun = { ...run, id: 'abc00000-1234-1234-1234-000000000001', mode: 'discovery', url: 'fixture://library/', status: 'completed' };
const visualIdentity = { stateId: 'fixture:/:entry', viewport: { width: 1024, height: 768, dpr: 1 }, fixtureVersion: 'library-v1', browserVersion: 'chromium-v1' };
const visualPage = { title: 'Visual library page', url: 'fixture://library/', stateHash: visualState, visualIdentity, artifacts: [] };
const oldId = 'abc00000-1234-1234-1234-000000000002';
const newId = 'abc00000-1234-1234-1234-000000000003';
const otherId = 'abc00000-1234-1234-1234-000000000004';
const diffToken = 'abc00000-1234-1234-1234-000000000005';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=', 'base64');
const ref = { mediaType: 'image/png', sha256: 'a'.repeat(64), sizeBytes: png.length, evidenceToken: diffToken };
const baseVersion = { baselineId: oldId, projectId: project.id, version: 1, status: 'approved', identity: visualIdentity, imageRef: ref, createdAt: '2026-12-01T00:00:00Z' };
function visualData(page = visualPage) {
  const graph = { status: 'observed-scope', pages: [page], edges: [], actions: [], unexplored: [] };
  return query => query.op === 'pageDetail' ? page : workflowData(visualRun, null, graph)(query);
}

test('Visual history prefers the matching state and a newly created version needs separate confirmation', async t => {
  const pending = { ...baseVersion, baselineId: newId, version: 3, status: 'pending' };
  const ui = await workflowPanel(t, query => {
    if (query.op === 'visualHistory') return { baselines: [baseVersion, { ...baseVersion, baselineId: otherId, version: 2,
      identity: { ...visualIdentity, stateId: 'different-state' } }] };
    if (query.op === 'visualCreate') return pending;
    if (query.op === 'visualConfirm') return { ...pending, status: 'approved' };
    if (query.op === 'visualCompare') return { status: 'match', baselineId: newId, changedPixels: 0, comparedPixels: 786432, diffRatio: 0 };
    return visualData()(query);
  });
  await ui.openTask();
  await ui.click('Visual comparison');
  const select = () => ui.get('select', node => node.children.flat().some(child => child?.props?.value === oldId));
  const named = (label) => ui.get('button', node => ui.text(node) === label);
  assert.deepEqual(ui.calls.find(call => call.op === 'visualHistory'), { op: 'visualHistory', projectId: project.id });
  assert.equal(select().props.value, oldId);
  assert.match(ui.text(), /Version 1.*Version 2/s);
  await ui.click('Save pending baseline');
  assert.equal(select().props.value, newId);
  assert.equal(named('Compare with selected baseline').props.disabled, true);
  assert.equal(ui.calls.some(call => call.op === 'visualConfirm'), false);
  await ui.click('Compare with selected baseline');
  assert.equal(ui.calls.some(call => call.op === 'visualCompare'), false);
  await ui.click('Confirm selected baseline');
  assert.equal(named('Compare with selected baseline').props.disabled, false);
  await ui.click('Compare with selected baseline');
  assert.deepEqual(ui.calls.filter(call => ['visualCreate', 'visualConfirm', 'visualCompare'].includes(call.op)), [
    { op: 'visualCreate', projectId: project.id, capture: { runId: visualRun.id, stateHash: visualState } },
    { op: 'visualConfirm', projectId: project.id, baselineId: newId },
    { op: 'visualCompare', projectId: project.id, baselineId: newId, capture: { runId: visualRun.id, stateHash: visualState } },
  ]);
  assert.match(ui.text(), /Matches the baseline/);
  assert.doesNotMatch(ui.text(), /[Ff]ont.*(confirmed|verified|missing)/);
});

test('Visual diff previews authorized PNG bytes and revokes stale Blob URLs', async t => {
  let comparisons = 0;
  const ui = await workflowPanel(t, query => {
    if (query.op === 'visualHistory') return { baselines: [baseVersion] };
    if (query.op === 'visualCompare') return ++comparisons === 1 ? { status: 'different', baselineId: oldId,
      baselineImageRef: ref, diffImageRef: ref, changedPixels: 5, comparedPixels: 100, diffRatio: 0.05, bounds: { x: 1, y: 2, width: 3, height: 4 } } :
      { status: 'incompatible', baselineId: oldId, reason: 'captureIdentity', mismatches: ['viewport'] };
    if (query.op === 'visualEvidence') return { mimeType: 'image/png', sha256: ref.sha256, sizeBytes: png.length, base64: png.toString('base64') };
    return visualData()(query);
  });
  await ui.openTask();
  await ui.click('Visual comparison');
  await ui.click('Compare with selected baseline');
  assert.match(ui.text(), /Differs from the baseline.*5 \/ 100.*5(\.0+)?%/s);
  assert.deepEqual(ui.calls.filter(call => call.op === 'visualEvidence').map(call => call.evidenceToken), [diffToken, diffToken]);
  assert.equal(ui.nodes().filter(node => node.type === 'img').length, 2);
  const image = ui.get('img');
  assert.equal(ui.blobs.get(image.props.src).type, 'image/png');
  assert.deepEqual(Buffer.from(await ui.blobs.get(image.props.src).arrayBuffer()), png);
  assert.deepEqual(ui.calls.find(call => call.op === 'visualEvidence'), { op: 'visualEvidence', projectId: project.id, evidenceToken: diffToken });
  await ui.click('Compare with selected baseline');
  assert.match(ui.text(), /Not comparable.*Viewport/s);
  assert.equal(ui.blobs.size, 0);
  await ui.click('Preview baseline');
  assert.equal(ui.blobs.size, 1);
  ui.unmount();
  assert.equal(ui.blobs.size, 0);
});

test('design runs disclose possible model data transfer beside the Start action', async t => {
  for (const mode of ['requirement', 'discovery', 'hybrid', 'explorer-only', 'automation']) {
    const selected = { ...run, mode, url: mode === 'requirement' ? '' : 'fixture://library/' };
    const ui = await workflowPanel(t, workflowData(selected));
    await ui.openTask();
    const status = ui.get('section', node => node.props['aria-label'] === 'Run status');
    const disclosure = /If the Host has enabled model-assisted design.*excerpts.*requirements.*page observations.*model provider.*Do not use sensitive inputs/s;
    if (['requirement', 'discovery', 'hybrid'].includes(mode)) {
      assert.match(ui.text(status), disclosure);
      assert.ok(ui.text(status).indexOf('model provider') < ui.text(status).indexOf('Analyze and generate design'));
    } else assert.doesNotMatch(ui.text(status), disclosure);
    assert.equal(ui.calls.some(call => call.op === 'startRun'), false);
  }
});

test('saved run targets are distinguishable in the picker and visible beside Start', async t => {
  const configured = { ...run, id: 'r2', mode: 'discovery', url: 'html://demo-guide/help.html' };
  const ui = await workflowPanel(t, query => {
    if (query.op === 'listRuns') return [run, configured];
    if (query.op === 'status' && query.runId === configured.id) return configured;
    return workflowData(run)(query);
  });
  assert.match(ui.text(), /Requirements only.*no browser/);
  assert.match(ui.text(), /html:\/\/demo-guide\/help\.html/);
  const status = () => ui.get('section', node => node.props['aria-label'] === 'Run status');
  await ui.openTask(text => text.includes('Requirements only'));
  assert.match(ui.text(status()), /Saved target:.*Requirements only.*no browser.*(Start run|Analyze and generate design)/s);
  await ui.click('Back to tasks');
  await ui.openTask(text => text.includes('html://'));
  assert.match(ui.text(status()), /Saved target:.*html:\/\/demo-guide\/help\.html.*(Start run|Analyze and generate design)/s);
  assert.doesNotMatch(ui.text(status()), /Requirements only/);
});

test('run failures expose localized safe remediation without echoing raw diagnostic strings', async t => {
  for (const [code, guidance] of [
    ['BROWSER_CACHE_MISSING', /verified Chromium cache.*Host administrator/s],
    ['BROWSER_PLATFORM_MISMATCH', /supported platform.*macOS.*Apple silicon/s],
    ['BROWSER_INTEGRITY_MISMATCH', /Chromium runtime.*verification.*Host administrator/s],
    ['PLAYWRIGHT_CORE_MISSING', /Playwright Core.*Host administrator/s],
    ['PLAYWRIGHT_CORE_API_MISMATCH', /Playwright Core.*verification.*Host administrator/s],
    ['internal failure with /private/path', /Review the Host configuration.*run again/s],
  ]) {
    const ui = await workflowPanel(t, workflowData({ ...run, status: 'failed', code }));
    await ui.openTask();
    const status = ui.get('section', node => node.props['aria-label'] === 'Run status');
    assert.match(ui.text(status), guidance);
    assert.equal(ui.text(status).includes(code), false);
  }
});

test('captures with identical page titles expose before/after phases or an ordinal', async t => {
  const title = 'Community Library';
  const url = 'http://127.0.0.1:5071/';
  const pages = ['before', 'after', undefined].map((phase, index) => ({ title, url, phase, stateHash: `${index + 1}`.repeat(64) }));
  const selected = { ...run, mode: 'explorer-only', url, status: 'completed' };
  const ui = await workflowPanel(t, query => {
    if (query.op === 'pageDetail') return pages.find(page => page.stateHash === query.stateHash);
    return workflowData(selected, null, { status: 'observed-scope', pages })(query);
  });
  await ui.openTask();
  const captures = ui.nodes().filter(node => node.type === 'button' && node.props.className === 'uit-explorer-tree-state');
  assert.equal(captures.length, 3);
  assert.match(captures.map(ui.text).join(' '), /Before action.*After action/s);
  await ui.click(ui.text(captures[1]));
  assert.match(ui.text(), /2222222222222222/);
});

test('bundle metadata describes V1 features and explicit Host enablement in both locales', () => {
  for (const [lang, required, obsolete] of [
    ['en', [/Explorer/i, /Automation/i, /Visual/i, /enable.*Host|Host.*enable/i], /smoke test/i],
    ['zh', [/探索/, /自动化/, /视觉/, /Host.*启用/], /只读工作台验证/],
  ]) {
    const { meta } = JSON.parse(fs.readFileSync(new URL(`../locale/${lang}.json`, import.meta.url), 'utf8'));
    for (const feature of required) assert.match(meta.description, feature);
    assert.doesNotMatch(meta.description, obsolete);
  }
});
