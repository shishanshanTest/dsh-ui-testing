import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import { createClientPlugin } from '../src/client/plugin.js';

const dictionaries = Object.fromEntries(['en', 'zh'].map(lang => [lang, JSON.parse(readFileSync(new URL(`../locale/${lang}.json`, import.meta.url)))]));
const contribution = { package: 'dsh-ui-testing', descriptors: [{ method: 'overview' }] };
const workflowContribution = { package: 'dsh-ui-testing-workflow', descriptors: [{ method: 'workflow', namespace: 'uiTestingWorkflow' }] };
const ok = value => ({ ok: true, value: { ok: true, value } });
const no = code => ({ ok: true, value: { ok: false, code } });
const project = { id: 'p1', name: 'Library', createdAt: '2026-12-01T00:00:00Z' };
const run = { id: 'r1', projectId: 'p1', mode: 'hybrid', url: 'fixture://library/', requirementsText: '', status: 'created', generation: 0, createdAt: project.createdAt, updatedAt: project.createdAt };
const page = { url: 'fixture://library/', title: '<strong>Library</strong>', stateHash: 'a'.repeat(64), artifacts: [{ kind: 'dom', filename: 'page-0001-dom.txt' }, { kind: 'screenshot', filename: 'page-0001-screenshot.png' }, { kind: 'other', filename: '../outside.html' }] };
const graph = { status: 'observed-scope', pages: [page], edges: [], actions: [{ url: page.url, label: 'Open details', status: 'observed', before: page.stateHash, after: page.stateHash }], unexplored: [] };
const design = {
  coverage: { status: 'applicable', total: 2, mapped: 1, verified: 1, conform: 1, difference: 0, unverified: 1 },
  requirements: [
    { id: 'REQ-1', pathname: '/', check: { operator: 'contains', text: 'Books' },
      source: { kind: 'requirement', line: 1, text: 'REQ-1: / contains "Books"' }, confirmation: 'provided' },
    { id: 'REQ-2', pathname: '/help', check: { operator: 'contains', text: 'Help' },
      source: { kind: 'requirement', line: 2, text: 'REQ-2: /help contains "Help"' }, confirmation: 'provided' },
  ],
  mappings: [
    { requirementId: 'REQ-1', pathname: '/', mapping: 'mapped', status: 'conform', reason: 'dom-check-matched' },
    { requirementId: 'REQ-2', pathname: '/help', mapping: 'unmapped', status: 'unverified', reason: 'pathname-not-observed' },
  ],
  testCases: [{ id: 'c1', title: 'Check library', status: 'candidate', confirmation: 'pending', steps: ['Read fixture'] }],
};

// Match the existing client contract's no-browser React/Host doubles. The
// production factory is evaluated from toString, as in the bundle generator.
async function panel(t, { capability = true, workflow, lang = 'en', mountWorkflow } = {}) {
  const mounts = [];
  const calls = [];
  const timeouts = new Map();
  const blobs = new Map();
  let nextTimeout = 0;
  let nextBlob = 0;
  let root;
  let output;
  let dirty = true;
  let frame;
  const frames = new Map();
  const hostEffects = [];
  const children = [];
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...kids) => ({ type, props: props ?? {}, children: kids }),
    useState(initial) {
      const owner = frame;
      const i = owner.index++;
      const hook = owner.hooks[i] ??= { value: typeof initial === 'function' ? initial() : initial };
      return [hook.value, value => {
        if (typeof value === 'function') value = value(hook.value);
        if (!Object.is(hook.value, value) && owner.active) { hook.value = value; dirty = true; }
      }];
    },
    useRef(initial) { return frame.hooks[frame.index++] ??= { current: initial }; },
    useEffect(start, deps) {
      const i = frame.index++;
      const previous = frame.hooks[i];
      if (previous && deps && previous.deps?.length === deps.length && deps.every((value, j) => Object.is(value, previous.deps[j]))) return;
      const hook = frame.hooks[i] = { deps, start, cleanup: previous?.cleanup };
      frame.effects.push(hook);
    },
  };
  function stop(owner) {
    owner.active = false;
    for (const hook of owner.hooks) hook.cleanup?.();
  }
  function draw(node, path, used) {
    if (Array.isArray(node)) return node.map((value, i) => draw(value, `${path}.${i}`, used));
    if (!node?.type) return node;
    if (node.type === React.Fragment) return draw(node.children, path, used);
    if (typeof node.type === 'function') {
      const key = `${path}:${node.props.key ?? ''}`;
      const previous = frames.get(key);
      if (previous && previous.type !== node.type) { stop(previous); frames.delete(key); }
      const owner = frames.get(key) ?? { type: node.type, hooks: [], active: true };
      frames.set(key, owner);
      used.add(key);
      owner.index = 0;
      owner.effects = [];
      frame = owner;
      const element = node.type(node.props);
      frame = undefined;
      return draw(element, key, used);
    }
    return { ...node, children: draw(node.children, path, used) };
  }
  function render() {
    if (!dirty || !root) return;
    dirty = false;
    const used = new Set();
    output = draw(React.createElement(root), 'panel', used);
    for (const [key, owner] of frames) {
      if (!used.has(key)) { stop(owner); frames.delete(key); continue; }
      for (const hook of owner.effects.splice(0)) { hook.cleanup?.(); hook.cleanup = hook.start(); }
    }
  }
  async function flush() {
    for (let i = 0; i < 12; i++) {
      render();
      await setImmediate();
      if (!dirty) return;
    }
    assert.fail('client did not settle');
  }
  const client = vm.runInNewContext(`(${createClientPlugin.toString()})`, {
    AbortController, atob, Blob, TextDecoder, TextEncoder,
    URL: {
      createObjectURL(blob) { const url = `blob:asset-${++nextBlob}`; blobs.set(url, blob); return url; },
      revokeObjectURL(url) { blobs.delete(url); },
    },
    setTimeout(callback) { timeouts.set(++nextTimeout, callback); return nextTimeout; },
    clearTimeout(id) { timeouts.delete(id); },
  });
  const mounting = new Set();
  const remote = {
    async overview() { return ok({ schemaVersion: 1, blocked: true, ...(capability ? { workflowVersion: 1 } : {}) }); },
    async workflow(query, signal) {
      assert.ok(signal instanceof AbortSignal);
      calls.push({ query: structuredClone(query), signal });
      return workflow?.(query, signal);
    },
  };
  const ctx = {
    effect: apply => { hostEffects.push(apply()); },
    inject(deps, callback) {
      assert.equal(mounting.has(deps[0]), true, `mount before injecting ${deps[0]}`);
      const effects = [];
      callback({ ...this, effect: apply => { effects.push(apply()); } });
      const dispose = async () => { for (const fn of effects.splice(0).reverse()) await fn(); };
      children.push(dispose);
      return Object.assign(Promise.resolve(), { dispose });
    },
    get(key) { return mounting.has(key) ? remote : undefined; },
    locale: { register: () => () => {}, bind: () => key => dictionaries[lang][key] ?? `missing:${key}` },
    slots: { inject: (_, fn) => fn(), register(options, component) { if (options.name === 'main') root = component; return () => {}; } },
    remote: {
      async $mount(value) {
        mounts.push(value.package);
        if (value === workflowContribution) await mountWorkflow?.();
        const namespace = value === contribution ? 'remote.uiTesting' : 'remote.uiTestingWorkflow';
        mounting.add(namespace);
        return async () => { mounting.delete(namespace); };
      },
    },
  };
  const parseOverview = result => result;
  await client(React, contribution, dictionaries, parseOverview, workflowContribution).apply(ctx);
  function unmount() {
    root = undefined;
    for (const owner of frames.values()) stop(owner);
    frames.clear();
  }
  const registered = root;
  async function reopen() { root = registered; dirty = true; await flush(); }
  async function dispose() { for (const fn of hostEffects.splice(0).reverse()) await fn(); }
  t.after(async () => { unmount(); await dispose(); for (const dispose of children) await dispose(); });
  await flush();
  function nodes(value) {
    if (Array.isArray(value)) return value.flatMap(nodes);
    return value?.type ? [value, ...nodes(value.children)] : [];
  }
  function text(value) {
    if (Array.isArray(value)) return value.map(text).join(' ');
    if (value?.type) return text(value.children);
    return (typeof value === 'string' || typeof value === 'number') ? String(value) : '';
  }
  const find = (type, label) => nodes(output).find(node => node.type === type && (label === undefined || text(node).trim() === label));
  function get(type, label) {
    const node = find(type, label);
    assert.ok(node, `find ${type} ${label ?? ''} in ${text(output)}`);
    return node;
  }
  async function press(node) {
    assert.ok(node && !node.props.disabled, 'button is available');
    node.props.onClick();
    await flush();
  }
  const click = label => press(get('button', label));
  const openSavedTask = () => press(nodes(output).find(node => node.type === 'button' && node.props.className === 'uit-task-row'));
  async function submit() { get('form').props.onSubmit({ preventDefault() {} }); await flush(); }
  async function change(node, value) { node.props.onChange({ target: { value }, currentTarget: { value } }); await flush(); }
  async function tick() {
    const timers = [...timeouts.values()];
    timeouts.clear();
    for (const fn of timers) fn();
    await flush();
  }
  return { mounts, mounting, calls, blobs, timeouts, get, find, text: (value = output) => text(value), nodes: () => nodes(output),
    change, click, openSavedTask, submit, flush, tick, unmount, reopen, dispose };
}

const standard = query => {
  if (query.op === 'listProjects') return ok([project]);
  if (query.op === 'listRuns') return ok([run]);
  if (query.op === 'status') return ok(run);
  throw new Error(`unexpected ${query.op}`);
};

test('an M1-A overview renders the original read-only panel without mounting workflow', async t => {
  const ui = await panel(t, { capability: false });
  assert.deepEqual(ui.mounts, ['dsh-ui-testing']);
  assert.deepEqual(ui.calls, []);
  assert.match(ui.text(), /Host connected. Execution is disabled./);
});

test('reopening during activation reuses the pending mount and a late activation is withdrawn', async t => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  let activation = first;
  const ui = await panel(t, { mountWorkflow: () => activation.promise, workflow: standard });
  ui.unmount();
  await ui.reopen();
  assert.deepEqual(ui.mounts, ['dsh-ui-testing', 'dsh-ui-testing-workflow']);
  first.resolve();
  await ui.flush();
  assert.equal(ui.calls.filter(({ query }) => query.op === 'listProjects').length, 1);
  ui.unmount();
  await ui.dispose();
  assert.equal(ui.mounting.size, 0);

  activation = second;
  const late = await panel(t, { mountWorkflow: () => activation.promise, workflow: standard });
  const disposed = late.dispose();
  second.resolve();
  await disposed;
  await late.flush();
  assert.equal(late.mounting.size, 0);
  assert.equal(late.calls.length, 0);
});

test('creates projects and sends only text requirements to createRun with the fixture default', async t => {
  const ui = await panel(t, { workflow: query => {
    if (query.op === 'listProjects') return ok([]);
    if (query.op === 'createProject') return ok(project);
    if (query.op === 'listRuns') return ok([]);
    if (query.op === 'createRun') return ok(run);
    return standard(query);
  } });
  assert.deepEqual(ui.mounts, ['dsh-ui-testing', 'dsh-ui-testing-workflow']);
  await ui.click('New project');
  await ui.change(ui.get('input'), 'Library');
  await ui.submit();
  assert.equal(ui.find('dialog'), undefined);
  await ui.click('New task');
  assert.ok(ui.find('dialog'));
  const targetKind = ui.nodes().find(node => node.type === 'select' && node.props.value === 'fixture');
  assert.ok(targetKind, 'task form defaults to the fixture');
  assert.ok(!ui.nodes().some(node => node.props.inputMode === 'url'));
  const modes = ui.nodes().filter(node => node.type === 'input' && node.props.type === 'radio');
  assert.equal(modes.find(node => node.props.checked)?.props.value, 'explorer-only', 'explorer-only is the default');
  assert.equal(ui.find('textarea'), undefined);
  assert.ok(!ui.nodes().some(node => node.type === 'input' && node.props.type === 'file'));
  await ui.change(modes.find(node => node.props.value === 'hybrid'), 'hybrid');
  await ui.change(ui.get('textarea'), 'REQ-1: / contains "Books"');
  await ui.submit();
  assert.deepEqual(ui.calls.filter(({query}) => query.op.startsWith('create')).map(({query}) => query), [
    { op: 'createProject', name: 'Library' }, { op: 'createRun', projectId: 'p1', mode: 'hybrid', url: 'fixture://library/', requirementsText: 'REQ-1: / contains "Books"' },
  ]);
  assert.equal(ui.find('dialog'), undefined);
  assert.equal(ui.calls.some(({ query }) => query.op === 'startRun'), false);
  assert.match(ui.text(), /Created/);
});

test('recent tasks show saved runs in order and open the selected result section without starting a run', async t => {
  const browser = { ...run, status: 'completed', createdAt: '2026-12-03T00:00:00Z' };
  const automation = { ...run, id: 'r2', mode: 'automation', caseId: 'library-navigation', status: 'completed', createdAt: '2026-12-02T00:00:00Z' };
  const requirementsOnly = { ...run, id: 'r3', mode: 'requirement', url: '', requirementsText: 'Check the catalog', status: 'completed' };
  const ui = await panel(t, { workflow: query => {
    if (query.op === 'listRuns') return ok([requirementsOnly, browser, automation]);
    if (query.op === 'status') return ok([browser, automation, requirementsOnly].find(row => row.id === query.runId));
    if (query.op === 'graph') return ok(graph);
    return standard(query);
  } });
  const recent = () => ui.nodes().filter(node => node.type === 'time').map(node => node.props.dateTime);
  assert.deepEqual(recent(), [browser.createdAt, automation.createdAt, requirementsOnly.createdAt]);
  assert.equal(ui.calls.some(({ query }) => query.op === 'status'), false);
  assert.equal(ui.find('dialog'), undefined);

  await ui.click('Visual');
  assert.deepEqual(recent(), [browser.createdAt, automation.createdAt], 'completed browser runs only; requirements-only had no browser');
  await ui.openSavedTask();
  assert.equal(ui.get('button', 'Visual comparison').props['aria-selected'], true);
  assert.deepEqual(ui.calls.find(({ query }) => query.op === 'status').query, { op: 'status', runId: browser.id });
  await ui.click('Back to tasks');
  assert.equal(ui.get('button', 'Visual').props['aria-pressed'], true);
  assert.equal(ui.calls.filter(({ query }) => query.op === 'listRuns').length, 2);

  await ui.click('Automation');
  assert.deepEqual(recent(), [automation.createdAt]);
  await ui.openSavedTask();
  assert.equal(ui.get('button', 'Automation').props['aria-selected'], true);
  assert.equal(ui.calls.some(({ query }) => query.op === 'startRun' || query.op === 'cancelRun'), false);
});

test('dispatches only state-appropriate controls, polls transitions, and aborts an in-flight poll on leaving', async t => {
  let current = run;
  let delayed;
  const ui = await panel(t, { workflow: query => {
    if (query.op === 'status') return delayed?.promise ?? ok(current);
    const statuses = { startRun: 'running', pauseRun: 'pausing', resumeRun: 'running', cancelRun: 'cancelling' };
    if (Object.hasOwn(statuses, query.op)) return ok(current = { ...current, status: statuses[query.op] });
    return standard(query);
  } });
  assert.deepEqual(ui.calls.map(({ query }) => query.op), ['listProjects', 'listRuns']);
  assert.equal(ui.find('button', 'Start run'), undefined);
  await ui.openSavedTask();
  assert.equal(ui.find('button', 'Pause run'), undefined);
  await ui.click('Analyze and generate design');
  assert.match(ui.text(), /Running/);
  assert.equal(ui.timeouts.size, 1);
  await ui.click('Pause run');
  current = { ...current, status: 'paused' };
  await ui.tick();
  assert.equal(ui.timeouts.size, 0);
  await ui.click('Resume run');
  await ui.click('Cancel run');
  delayed = Promise.withResolvers();
  await ui.tick();
  const poll = ui.calls.at(-1);
  assert.deepEqual(poll.query, { op: 'status', runId: 'r1' });
  assert.equal(poll.signal.aborted, false);
  ui.unmount();
  assert.equal(poll.signal.aborted, true);
  delayed.resolve(ok({ ...current, status: 'completed' }));
  await ui.flush();
  assert.equal(ui.timeouts.size, 0);
  assert.deepEqual(ui.calls.filter(({query}) => /Run$/.test(query.op)).map(({query}) => query), ['startRun', 'pauseRun', 'resumeRun', 'cancelRun'].map(op => ({ op, runId: 'r1' })));
});

test('renders page/action/coverage/design data and keeps HTML evidence and reports inert', async t => {
  const finished = { ...run, status: 'completed' };
  const text = '<script>alert(1)</script>';
  const ui = await panel(t, { workflow: query => {
    if (query.op === 'listRuns') return ok([finished]);
    if (query.op === 'status') return ok(finished);
    if (query.op === 'graph') return ok(graph);
    if (query.op === 'design') return ok(design);
    if (query.op === 'pageDetail') return ok(page);
    if (query.op === 'evidence') return ok({ filename: query.filename, mimeType: query.filename.endsWith('.png') ? 'image/svg+xml' : 'text/plain', sha256: 'a'.repeat(64), sizeBytes: Buffer.byteLength(text), base64: Buffer.from(text).toString('base64') });
    if (query.op === 'report') return ok('# Library\n<script>never run</script>');
    return standard(query);
  } });
  await ui.openSavedTask();
  await ui.click('Relationships');
  assert.match(ui.text(), /Open details/);
  await ui.click('Requirements');
  assert.match(ui.text(), /Verified:\s*1 \/ 2/);
  assert.match(ui.text(), /REQ-2/);
  await ui.click('Test points & cases');
  assert.match(ui.text(), /Check library/);
  await ui.click('Explore');
  await ui.click(page.title);
  assert.match(ui.text(), /Page details.*fixture:\/\/library\//s);
  assert.equal(ui.find('button', '../outside.html'), undefined);
  await ui.click('page-0001-dom.txt');
  assert.deepEqual(ui.calls.at(-1).query, { op: 'evidence', runId: 'r1', filename: 'page-0001-dom.txt' });
  assert.equal(ui.text(ui.get('pre')), text);
  assert.equal(ui.find('script'), undefined);
  assert.ok(ui.nodes().find(node => node.type === 'a' && node.props.download === 'page-0001-dom.txt'));
  await ui.click('page-0001-screenshot.png');
  assert.equal(ui.find('img'), undefined, 'SVG is not shown using a PNG filename');
  assert.match(ui.text(), /not a supported preview/i);
  assert.ok(!ui.nodes().some(node => node.type === 'a' && node.props.download?.endsWith('.png')));
  await ui.click('Report');
  const download = ui.get('a', 'Download report');
  assert.equal(download.props.download, 'report.md');
  assert.equal(ui.text(ui.get('pre')), '# Library\n<script>never run</script>');
  assert.equal(await ui.blobs.get(download.props.href).text(), '# Library\n<script>never run</script>');
  assert.ok(ui.nodes().every(node => !node.props.dangerouslySetInnerHTML));
  ui.unmount();
  assert.equal(ui.blobs.size, 0);
});

test('discovery never claims requirements coverage and malformed or active raster payloads do not get rendered', async t => {
  const finished = { ...run, mode: 'discovery', status: 'completed' };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX2UAAAAASUVORK5CYII=', 'base64');
  const ui = await panel(t, { workflow: query => {
    if (query.op === 'listRuns') return ok([finished]);
    if (query.op === 'status') return ok(finished);
    if (query.op === 'graph') return ok(graph);
    if (query.op === 'design') return ok({ coverage: { status: 'not-applicable', total: null, mapped: null, verified: null, conform: null, difference: null, unverified: null } });
    if (query.op === 'pageDetail') return ok(page);
    if (query.op === 'evidence') return ok({ filename: query.filename, mimeType: 'image/png', sha256: 'a'.repeat(64), sizeBytes: png.length, base64: png.toString('base64') });
    return standard(query);
  } });
  await ui.openSavedTask();
  await ui.click('Requirements');
  assert.match(ui.text(), /Not applicable · no requirements to measure/);
  assert.doesNotMatch(ui.text(), /Verified:/);
  await ui.click('Explore');
  await ui.click(page.title);
  await ui.click('page-0001-screenshot.png');
  const image = ui.get('img');
  assert.equal(ui.blobs.get(image.props.src).type, 'image/png');
  assert.deepEqual(Buffer.from(await ui.blobs.get(image.props.src).arrayBuffer()), png);
  assert.equal(ui.find('iframe'), undefined);
  assert.equal(ui.get('a', 'Download evidence').props.download, 'page-0001-screenshot.png');
  await ui.click('page-0001-dom.txt');
  assert.equal(ui.blobs.has(image.props.src), false);
  assert.equal(ui.find('img'), undefined);
  assert.match(ui.text(), /not a supported preview/);
});

test('domain refusal is visible in Chinese without exposing raw Host error details', async t => {
  const ui = await panel(t, { lang: 'zh', workflow: query => query.op === 'listProjects' ? no('FORBIDDEN') : standard(query) });
  assert.match(ui.text(), /无权/);
  assert.doesNotMatch(ui.text(), /FORBIDDEN|missing:/);
});
