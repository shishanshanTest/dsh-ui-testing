import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { BrowserManager } from '../src/browser/manager.js';
import { explore } from '../src/explorer/engine.js';
import { createEvidenceStore } from '../src/explorer/evidence.js';

const adapterModule = import('../src/browser/playwright-adapter.js').catch(error => ({ error }));
const ORIGIN = 'http://127.0.0.1:4173';
const HOME = `${ORIGIN}/fixture`;
const ABOUT = `${ORIGIN}/about?mode=fixture`;
const HTML = '<title>Fixture</title><main><h1>Fixture</h1></main>';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQVDL+DwACFAFmBODefwAAAABJRU5ErkJggg==', 'base64');

async function factory() {
  const loaded = await adapterModule;
  assert.equal(typeof loaded.createPlaywrightAdapter, 'function', 'the fixture adapter must export its factory');
  return loaded.createPlaywrightAdapter;
}

function mockElement(tag, attributes = {}, text = '') {
  const attrs = new Map(Object.entries(attributes));
  return {
    localName: tag,
    type: tag === 'input' ? attrs.get('type') ?? 'text' : undefined,
    getAttribute: name => attrs.get(name) ?? null,
    removeAttribute: name => attrs.delete(name),
    hasAttribute: name => attrs.has(name),
    matches: selector => selector === ':disabled' && attrs.has('disabled'),
    get textContent() { return text; },
    set textContent(next) { text = next; },
    get value() { return attrs.get('value') ?? ''; },
    set value(next) { attrs.set('value', next); },
    hidden: attrs.has('hidden'),
    labels: [],
  };
}

function chromiumSeam(options = {}) {
  const child = { pid: 4271, exitCode: null, signalCode: null, killed: false };
  const calls = [];
  const snapshots = [];
  const requests = [];
  const routes = { websocket: null, request: null };
  const heading = mockElement('h1', {}, 'Fixture');
  const input = mockElement('input', { 'aria-label': 'Example input', value: 'private-input' });
  const label = mockElement('label', {}, 'Feedback');
  const textarea = mockElement('textarea', {}, 'private-textarea');
  textarea.labels = [label];
  const select = mockElement('select');
  select.selectedIndex = 1;
  const editable = mockElement('div', { contenteditable: 'true', role: 'textbox' }, 'private-editable');
  const button = mockElement('button', { disabled: '' }, 'Read details');
  const form = mockElement('form', { 'aria-label': 'Example form' });
  const formTitle = mockElement('h2', { id: 'form-title' }, 'Named by heading');
  const linkedForm = mockElement('form', { 'aria-labelledby': 'form-title' });
  const anchors = ['https://example.org/other', '/missing', '/about?mode=fixture', ABOUT, 'javascript:void(0)']
    .map(href => mockElement('a', { href }, 'Read'));
  const elements = [heading, input, textarea, select, editable, button, form, formTitle, linkedForm,
    ...options.anchors ?? anchors, ...options.elements ?? []];
  const document = {
    title: 'Fixture page',
    getElementById: id => elements.find(el => el.getAttribute('id') === id) ?? null,
    querySelectorAll(selector) {
      const tags = new Set(selector.split(',').map(part => part.trim()));
      return elements.filter(element => tags.has(element.localName) ||
        (tags.has('[role]') && element.hasAttribute('role')) ||
        (tags.has('[contenteditable]') && element.hasAttribute('contenteditable')) ||
        (tags.has('a[href]') && element.localName === 'a'));
    },
  };
  let currentUrl = 'about:blank';
  const frame = {};
  async function request(url, { method = 'GET', resource = 'document', navigation = true, redirected = null, target = frame } = {}) {
    const result = {};
    requests.push({ url, method, result });
    await routes.request({
      request: () => ({ url: () => url, method: () => method, resourceType: () => resource,
        isNavigationRequest: () => navigation, redirectedFrom: () => redirected, frame: () => target }),
      async abort(code) { assert.equal(result.type, undefined); Object.assign(result, { type: 'abort', code }); },
      async fulfill(response) { assert.equal(result.type, undefined); Object.assign(result, { type: 'fulfill', response }); },
      async continue() { assert.fail('fixture HTTP must never reach the network'); },
      async fallback() { assert.fail('fixture HTTP must never fall through'); },
      async fetch() { assert.fail('fixture HTTP must never be fetched'); },
    });
    return result;
  }
  const context = {
    async route(pattern, handler) {
      assert.ok(pattern instanceof RegExp ? pattern.test(HOME) && pattern.test('https://example.org/plausible') : pattern === '**/*');
      routes.request = handler;
    },
    async routeWebSocket(pattern, handler) {
      assert.ok(pattern instanceof RegExp ? pattern.test('wss://example.org/ws') : pattern === '**/*');
      routes.websocket = handler;
    },
    async newPage() {
      assert.ok(routes.request && routes.websocket, 'policies are installed before a page exists');
      return page;
    },
    async close() { calls.push(['context.close']); },
  };
  const page = {
    mainFrame: () => frame,
    url: () => currentUrl,
    async goto(url, navOptions) {
      calls.push(['goto', url, navOptions]);
      if (options.beforeNavigation) await options.beforeNavigation({ request, routes });
      const result = await request(url);
      assert.equal(result.type, 'fulfill', 'exact top-level fixture is fulfilled');
      assert.equal(result.response.status, 200);
      currentUrl = options.finalUrl ?? url;
      return { status: () => 200, url: () => url, request: () => ({ redirectedFrom: () => null }) };
    },
    async evaluate(callback, argument) {
      return runInNewContext(`(${callback})(argument)`, { argument, document });
    },
    async title() { return document.title; },
    async ariaSnapshot(settings) {
      snapshots.push(settings);
      const value = [input.value, textarea.textContent, editable.textContent].join('');
      return options.aria ?? `- heading "Fixture" [level=1]\n- textbox "Example input"${value ? `: ${value}` : ''}`;
    },
    async screenshot(settings) {
      calls.push(['screenshot', settings]);
      assert.equal(input.value + textarea.textContent + editable.textContent, '');
      assert.equal(select.selectedIndex, -1);
      return options.png ?? PNG;
    },
  };
  const server = {
    process: () => child,
    wsEndpoint: () => 'ws://127.0.0.1:40001/private-mock-capability',
    async close() {
      calls.push(['close']);
      if (options.onClose) return options.onClose(child);
      child.exitCode = 0;
    },
  };
  const chromium = {
    async launchServer(settings) {
      calls.push(['launchServer', settings]);
      await options.onLaunch?.();
      return server;
    },
    async connect(endpoint) {
      assert.equal(endpoint, server.wsEndpoint());
      await options.onConnect?.();
      return {
        async newContext(settings) { calls.push(['newContext', settings]); return context; },
        async close() { calls.push(['browser.close']); },
      };
    },
  };
  return { chromium, calls, snapshots, requests, request, routes, child };
}

function fixtureOptions(chromium) {
  return { chromium, fixturePages: new Map([[HOME, HTML], [ABOUT, '<title>About</title>']]) };
}

test('accepts only exact canonical fixture keys at one explicit numeric loopback origin', async () => {
  const create = await factory();
  const seam = chromiumSeam();
  for (const invalid of [
    'http://localhost:4173/fixture', 'http://127.1:4173/fixture', 'http://127.0.0.1/fixture',
    'http://127.0.0.1:0/fixture', 'https://127.0.0.1:4173/fixture', `${HOME}#`, `${HOME}#fragment`,
    `${ORIGIN}/a/../fixture`, 'http://user@127.0.0.1:4173/fixture', 'http://example.org:4173/fixture',
  ]) assert.throws(() => create({ chromium: seam.chromium, fixturePages: new Map([[invalid, HTML]]) }));
  assert.throws(() => create({ chromium: seam.chromium, fixturePages: new Map([[HOME, HTML], ['http://127.0.0.1:4174/fixture', HTML]]) }));
  assert.throws(() => create({ chromium: seam.chromium, fixturePages: new Map([[HOME, Buffer.from(HTML)]]) }));
  assert.throws(() => create({ chromium: seam.chromium, allowedUrls: [HOME] }));
  assert.deepEqual(seam.calls, []);
});

test('only fulfills the requested top-level GET from copied fixture bytes; no network or redirect fallthrough', async () => {
  const create = await factory();
  const seam = chromiumSeam({ async beforeNavigation({ request, routes }) {
    for (const [url, init] of [
      [HOME, { method: 'POST' }], [HOME, { resource: 'script', navigation: false }],
      [HOME, { target: {} }], [HOME, { redirected: {} }], [ABOUT], [`${HOME}?other=1`], ['https://example.org/'],
    ]) assert.equal((await request(url, init)).type, 'abort');
    let closed = false;
    await routes.websocket({ close() { closed = true; }, connectToServer() { assert.fail('WebSocket leak'); } });
    assert.equal(closed, true);
  } });
  const settings = fixtureOptions(seam.chromium);
  const adapter = create(settings);
  settings.fixturePages.set(HOME, 'changed fixture');
  settings.fixturePages.set(`${ORIGIN}/extra`, 'late addition');
  const browser = await adapter.open({});
  assert.deepEqual(Object.keys(adapter), ['open']);
  assert.deepEqual(Object.keys(browser).sort(), ['close', 'observe']);
  await browser.observe(HOME, {});
  const allowed = seam.requests.filter(row => row.result.type === 'fulfill');
  assert.equal(allowed.length, 1);
  assert.equal(allowed[0].result.response.body, HTML);
  assert.match(allowed[0].result.response.headers['content-security-policy'], /default-src 'none'/);
  assert.match(allowed[0].result.response.headers['content-security-policy'], /(?:^|;\s*)sandbox(?:;|$)/);
  assert.equal(allowed[0].result.response.headers.location, undefined);
  for (const url of [`${ORIGIN}/extra`, `${HOME}#same`, `${HOME}?other=1`]) await assert.rejects(browser.observe(url, {}));
  const launch = seam.calls.find(([name]) => name === 'launchServer')[1];
  assert.equal(launch.host, '127.0.0.1');
  assert.equal(launch.headless, true);
  assert.equal(launch.chromiumSandbox, true);
  assert.equal(launch.channel, undefined);
  assert.equal(launch.executablePath, undefined);
  assert.equal(launch.userDataDir, undefined);
  assert.deepEqual(launch.env, {});
  const context = seam.calls.find(([name]) => name === 'newContext')[1];
  assert.equal(context.javaScriptEnabled, false);
  assert.equal(context.serviceWorkers, 'block');
  assert.equal(context.acceptDownloads, false);
  assert.deepEqual(await browser.close(), { confirmed: true });
  assert.deepEqual(seam.calls.slice(-3).map(([name]) => name), ['context.close', 'browser.close', 'close']);
});

test('captures safe semantic metadata, mocked Playwright ARIA, and synthetic viewport PNG without input values', async () => {
  const create = await factory();
  const seam = chromiumSeam();
  const browser = await create(fixtureOptions(seam.chromium)).open();
  const observation = await browser.observe(HOME);
  assert.equal(observation.url, HOME);
  assert.equal(observation.title, 'Fixture page');
  assert.match(observation.dom, /^h1: Fixture$/m);
  assert.ok(observation.controls.some(item => item.tag === 'input' && item.label === 'Example input'));
  assert.ok(observation.controls.some(item => item.tag === 'textarea' && item.label === 'Feedback'));
  assert.ok(observation.controls.some(item => item.tag === 'button' && item.label === 'Read details' && item.disabled));
  assert.ok(observation.controls.some(item => item.tag === 'form' && item.label === 'Example form'));
  assert.ok(observation.controls.some(item => item.tag === 'form' && item.label === 'Named by heading'));
  assert.doesNotMatch(JSON.stringify(observation), /private-(input|textarea|editable)/);
  assert.deepEqual(observation.links, [ABOUT]);
  assert.equal(observation.accessibility, '- heading "Fixture" [level=1]\n- textbox "Example input"');
  assert.equal(seam.snapshots.length, 1);
  assert.ok(seam.snapshots[0].depth > 0 && seam.snapshots[0].depth <= 8 && seam.snapshots[0].timeout > 0);
  assert.equal(seam.snapshots[0].mode, 'default');
  assert.deepEqual(observation.png, PNG);
  const screenshot = seam.calls.find(([name]) => name === 'screenshot')[1];
  assert.equal(screenshot.type, 'png');
  assert.equal(screenshot.fullPage, false);
  assert.equal(screenshot.path, undefined);
  await browser.close();
});

async function fixtureEvidence(t, png) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'synthetic-png-evidence-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const evidence = await createEvidenceStore(root);
  const create = await factory();
  const seam = chromiumSeam({ png });
  const manager = new BrowserManager(create(fixtureOptions(seam.chromium)));
  const run = (writer = evidence) => explore({ manager, startUrl: HOME, allowedUrls: [HOME], evidence: writer });
  return { evidence, manager, run };
}

// Builds test variants while intentionally keeping every chunk CRC correct.
function pngChunk(kind, payload) {
  const chunk = Buffer.alloc(12 + payload.length);
  chunk.writeUInt32BE(payload.length);
  chunk.write(kind, 4);
  payload.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function withIdat(payload) {
  return Buffer.concat([PNG.subarray(0, 33), pngChunk('IDAT', payload), PNG.subarray(-12)]);
}

function corruptCrc() {
  const corrupt = Buffer.from(PNG);
  corrupt[41] ^= 1;
  return corrupt;
}

test('indexes the exact synthetic PNG returned by the mocked adapter and decodes the on-disk bytes', async t => {
  const { evidence, manager, run } = await fixtureEvidence(t, PNG);
  const result = await run();
  assert.deepEqual(manager.status(), { state: 'idle' });
  const dir = evidence.runDirectory;
  const index = JSON.parse(await readFile(join(dir, 'result.json'), 'utf8'));
  assert.deepEqual(index.pages, [{ url: HOME, title: 'Fixture page', stateHash: result.pages[0].stateHash,
    evidenceManifest: 'page-0001-manifest.json' }]);
  const { artifacts } = JSON.parse(await readFile(join(dir, index.pages[0].evidenceManifest), 'utf8'));
  const expected = { kind: 'png', filename: 'page-0001-screenshot.png', mediaType: 'image/png', sizeBytes: 70,
    sha256: createHash('sha256').update(PNG).digest('hex') };
  assert.deepEqual(artifacts.find(artifact => artifact.kind === 'png'), expected);
  assert.deepEqual(result.pages[0].artifacts.find(artifact => artifact.kind === 'png'), expected);
  const persisted = await readFile(join(dir, expected.filename));
  assert.deepEqual(persisted, PNG);
  assert.equal(persisted.readUInt32BE(16), 1);
  assert.equal(persisted.readUInt32BE(20), 1);
  assert.equal(crc32(persisted.subarray(37, 54)), persisted.readUInt32BE(54));
  assert.deepEqual(inflateSync(persisted.subarray(41, 54), { maxOutputLength: 5 }), Buffer.from([0, 17, 34, 51, 255]));
  await evidence.verifyPngEvidence();
});

test('accepts an 8-bit RGB fixture with consecutive IDAT chunks and an ancillary chunk', async t => {
  const ihdr = Buffer.from(PNG.subarray(16, 29));
  ihdr[9] = 2;
  const pixels = deflateSync(Buffer.from([0, 17, 34, 51]));
  const bytes = Buffer.concat([PNG.subarray(0, 8), pngChunk('IHDR', ihdr), pngChunk('sRGB', Buffer.of(0)),
    pngChunk('IDAT', pixels.subarray(0, 3)), pngChunk('IDAT', pixels.subarray(3)), PNG.subarray(-12)]);
  const { evidence, run } = await fixtureEvidence(t, bytes);
  const { pages } = await run();
  const artifact = pages[0].artifacts.find(artifact => artifact.kind === 'png');
  assert.deepEqual(await readFile(join(evidence.runDirectory, artifact.filename)), bytes);
  await evidence.verifyPngEvidence();
});

test('rejects corrupt or unbounded synthetic PNG before writing any evidence', async t => {
  const compressed = deflateSync(Buffer.from([0, 17, 34, 51, 255]));
  const hugeHeader = Buffer.from(PNG);
  hugeHeader.writeUInt32BE(0x7fffffff, 16);
  hugeHeader.writeUInt32BE(crc32(hugeHeader.subarray(12, 29)), 29);
  const overRowBudget = Buffer.from(PNG.subarray(16, 29));
  overRowBudget.writeUInt32BE(4096, 0);
  overRowBudget.writeUInt32BE(4096, 4);
  const idat = pngChunk('IDAT', compressed);
  for (const [name, png] of [
    ['bad CRC', corruptCrc()],
    ['truncated chunk', PNG.subarray(0, -1)],
    ['large dimensions', hugeHeader],
    ['large decoded image within per-axis bound', Buffer.concat([PNG.subarray(0, 8), pngChunk('IHDR', overRowBudget), PNG.subarray(33)])],
    ['duplicate header', Buffer.concat([PNG.subarray(0, 33), PNG.subarray(8)])],
    ['nonconsecutive IDAT', Buffer.concat([PNG.subarray(0, 33), idat, pngChunk('tEXt', Buffer.from('k\0v')), idat, PNG.subarray(-12)])],
    ['trailing file bytes', Buffer.concat([PNG, Buffer.of(0)])],
    ['bad zlib stream despite good CRC', withIdat(Buffer.from('not zlib'))],
    ['inflated bytes exceed the declared scanline budget', withIdat(deflateSync(Buffer.alloc(1024 * 1024)))],
    ['short scanline', withIdat(deflateSync(Buffer.from([0, 17, 34, 51])))],
    ['invalid filter byte', withIdat(deflateSync(Buffer.from([5, 17, 34, 51, 255])))],
    ['trailing compressed bytes', withIdat(Buffer.concat([compressed, Buffer.of(0)]))],
  ]) await t.test(name, async sub => {
    const { evidence, manager, run } = await fixtureEvidence(sub, png);
    await assert.rejects(run(), /PNG/);
    assert.deepEqual(await readdir(evidence.runDirectory), []);
    assert.deepEqual(manager.status(), { state: 'idle' });
  });
});

test('refuses to commit a result index after on-disk PNG is replaced with same-length valid bytes', async t => {
  const { evidence, run } = await fixtureEvidence(t, PNG);
  const different = withIdat(deflateSync(Buffer.from([0, 17, 34, 50, 255])));
  assert.equal(different.length, PNG.length);
  await assert.rejects(run({ ...evidence, async writeResult(result) {
    await writeFile(join(evidence.runDirectory, 'page-0001-screenshot.png'), different);
    await evidence.writeResult(result);
  } }), /PNG.*SHA-256/);
  assert.ok(!(await readdir(evidence.runDirectory)).includes('result.json'));
});

test('post-commit verification rejects mismatched result index, page manifest, and PNG size', async t => {
  const { evidence, run } = await fixtureEvidence(t, PNG);
  await run();
  const dir = evidence.runDirectory;
  for (const [filename, modified, error] of [
    ['result.json', bytes => bytes.toString().replace('page-0001-manifest.json', '../outside.json'), /result index/i],
    ['page-0001-manifest.json', bytes => bytes.toString().replace(/"sizeBytes":70/, '"sizeBytes":5'), /page manifest/i],
    ['page-0001-screenshot.png', bytes => bytes.subarray(0, -1), /PNG.*size/],
  ]) {
    const path = join(dir, filename);
    const original = await readFile(path);
    await writeFile(path, modified(original));
    await assert.rejects(evidence.verifyPngEvidence(), error);
    await writeFile(path, original);
  }
  await evidence.verifyPngEvidence();
});

test('resolves fragment links to configured pages without treating malformed raw hrefs as links', async () => {
  const create = await factory();
  const anchors = ['\\fixture', 'http:\\\\127.0.0.1:4173\\fixture', '/fix\tture', ' /fixture',
    '/about?mode=fixture#details'].map(href => mockElement('a', { href }, 'Read'));
  const seam = chromiumSeam({ anchors });
  const browser = await create(fixtureOptions(seam.chromium)).open();
  assert.deepEqual((await browser.observe(HOME)).links, [ABOUT]);
  await browser.close();
});

test('bounds outline, controls, text, accessibility and fixture HTML size', async () => {
  const create = await factory();
  const repeated = 'X'.repeat(120_000);
  const seam = chromiumSeam({ aria: repeated, elements: Array.from({ length: 300 }, () => mockElement('button', {}, 'X'.repeat(3000))) });
  assert.throws(() => create({ chromium: seam.chromium, fixturePages: new Map([[HOME, 'X'.repeat(1024 * 1024)]]) }));
  const browser = await create(fixtureOptions(seam.chromium)).open();
  const { dom, controls, accessibility } = await browser.observe(HOME);
  assert.ok(dom.split('\n').length > 1 && dom.split('\n').length < 300);
  assert.ok(controls.length > 1 && controls.length < 300);
  assert.ok(dom.split('\n').every(line => line.length <= 300));
  assert.ok(controls.every(item => item.label.length <= 300));
  assert.ok(accessibility.length > 0 && accessibility.length < repeated.length);
  await browser.close();
});

test('rejects URL drift even if navigation reports success', async () => {
  const create = await factory();
  const seam = chromiumSeam({ finalUrl: ABOUT });
  const browser = await create(fixtureOptions(seam.chromium)).open();
  await assert.rejects(browser.observe(HOME), /fixture|navigation/i);
  assert.equal(seam.snapshots.length, 0);
  await browser.close();
});

test('partial acquire errors may confirm cleanup only with owned process-exit evidence', async () => {
  const create = await factory();
  const mapped = chromiumSeam({ async onConnect() { throw new Error('connect failed'); } });
  await assert.rejects(create(fixtureOptions(mapped.chromium)).open(), error => error.cleanupConfirmed === true);
  assert.equal(mapped.calls.filter(([name]) => name === 'close').length, 1);
  const noExit = chromiumSeam({ async onConnect() { throw new Error('connect failed'); }, onClose(child) { child.killed = true; } });
  await assert.rejects(create(fixtureOptions(noExit.chromium)).open(), error => error.cleanupConfirmed !== true);
  const hidden = chromiumSeam({ onLaunch() { throw Object.assign(new Error('unknown post-spawn failure'), { cleanupConfirmed: true }); } });
  await assert.rejects(create(fixtureOptions(hidden.chromium)).open(), error => error.cleanupConfirmed !== true);
});

test('abort before launch never starts Chromium; abort while launch is pending closes a late server', async () => {
  const create = await factory();
  const cancelled = new AbortController();
  cancelled.abort();
  const unused = chromiumSeam();
  await assert.rejects(create(fixtureOptions(unused.chromium)).open({ signal: cancelled.signal }), error => error.cleanupConfirmed === true);
  assert.deepEqual(unused.calls, []);
  const ac = new AbortController();
  const slow = Promise.withResolvers();
  const late = chromiumSeam({ onLaunch: () => slow.promise });
  const acquiring = create(fixtureOptions(late.chromium)).open({ signal: ac.signal });
  ac.abort();
  slow.resolve();
  await assert.rejects(acquiring, error => error.cleanupConfirmed === true);
  assert.deepEqual(late.calls.map(call => call[0]), ['launchServer', 'close']);
});

test('abort rejects an active observation without authorizing another navigation', async () => {
  const create = await factory();
  const start = Promise.withResolvers();
  const navigation = Promise.withResolvers();
  const seam = chromiumSeam({ async beforeNavigation() { start.resolve(); await navigation.promise; } });
  const browser = await create(fixtureOptions(seam.chromium)).open();
  const ac = new AbortController();
  const observing = browser.observe(HOME, { signal: ac.signal });
  await start.promise;
  await assert.rejects(browser.observe(ABOUT));
  ac.abort();
  await assert.rejects(observing, { name: 'AbortError' });
  await assert.rejects(browser.observe(ABOUT));
  const closing = browser.close();
  // Let queued cleanup begin while goto is still deferred, but always unblock the mock.
  await new Promise(setImmediate);
  const earlyCloseCalls = seam.calls.filter(([name]) => name === 'close' || name.endsWith('.close'));
  navigation.resolve();
  await closing;
  assert.deepEqual(earlyCloseCalls, []);
  assert.equal(seam.calls.filter(([name]) => name === 'goto').length, 1);
  assert.equal(seam.snapshots.length, 0);
  assert.ok(!seam.calls.some(([name]) => name === 'screenshot'));
});

test('close is idempotent and refuses a resolved shutdown without child exit status', async () => {
  const create = await factory();
  const notExited = chromiumSeam({ onClose(child) { child.killed = true; } });
  const uncertain = await create(fixtureOptions(notExited.chromium)).open();
  await assert.rejects(uncertain.close(), /confirm|exit/i);
  await assert.rejects(uncertain.close(), /confirm|exit/i);
  await assert.rejects(uncertain.observe(HOME));
  assert.equal(notExited.calls.filter(([name]) => name === 'close').length, 1);
  const signaled = chromiumSeam({ onClose(child) { child.signalCode = 'SIGTERM'; } });
  const closed = await create(fixtureOptions(signaled.chromium)).open();
  assert.deepEqual(await Promise.all([closed.close(), closed.close()]), [{ confirmed: true }, { confirmed: true }]);
  assert.equal(signaled.calls.filter(([name]) => name === 'close').length, 1);
});
