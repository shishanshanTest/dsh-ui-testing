import assert from 'node:assert/strict';
import { chmod, link, mkdir, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const staticTargets = () => import('../src/host/static-targets.js');
const local = 'html://library/home.html';
const localPages = { '/home.html': 'index.html', '/help': 'help.html' };
const fixtureHeaders = { 'Content-Type': 'text/html; charset=utf-8', 'X-UI-Testing-Target': 'static-v1' };

async function privateTargets(t) {
  const parent = await realpath(tmpdir());
  const dataRoot = await mkdtemp(join(parent, 'v1-targets-test-'));
  assert.equal(dirname(dataRoot), parent);
  t.after(() => rm(dataRoot, { recursive: true, force: true }));
  const directory = join(dataRoot, 'targets');
  await mkdir(directory, { mode: 0o700 });
  await writeFile(join(directory, 'index.html'), '<h1>Library</h1><a href="/not-approved">Link</a>');
  await writeFile(join(directory, 'help.html'), '<h1>Help</h1>');
  return { dataRoot, directory, targets: [{ url: local, pages: { ...localPages } }] };
}

async function serve(t, handler) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('undefined configuration admits no static target or source read', async () => {
  const { createStaticTargets } = await staticTargets();
  const target = createStaticTargets({});
  assert.equal(target.has(local), false);
  await assert.rejects(target.snapshot(local));
});

test('snapshots only approved private HTML path mappings, without following document links', async t => {
  const { createStaticTargets } = await staticTargets();
  const options = await privateTargets(t);
  const target = createStaticTargets(options);
  options.targets[0].pages['/not-approved'] = 'missing.html';
  assert.equal(target.has(local), true);
  const { pathname, pages } = await target.snapshot(local);
  assert.equal(pathname, '/home.html');
  assert.deepEqual(pages, new Map([
    ['/home.html', Buffer.from('<h1>Library</h1><a href="/not-approved">Link</a>')],
    ['/help', Buffer.from('<h1>Help</h1>')],
  ]));
  for (const url of [
    'html://library/help', 'html://library/not-approved', 'html://unknown/home.html', 'html://LIBRARY/home.html',
    'html://user:pass@library/home.html', 'html://library/home.html?q=1', 'html://library/home.html?',
    'html://library/home.html#title', 'html://library/home.html#', 'html://library/%68ome.html',
    ' html://library/home.html', `${local}\n`, new URL(local),
  ]) {
    assert.equal(target.has(url), false, String(url));
    await assert.rejects(target.snapshot(url));
  }
});

test('rejects malformed configured starts and path lists as a whole', async t => {
  const { createStaticTargets } = await staticTargets();
  const { dataRoot } = await privateTargets(t);
  for (const url of [
    'http://localhost:32123/', 'http://example.invalid:32123/', 'http://127.0.0.2:32123/',
    'https://127.0.0.1:32123/', 'http://127.1:32123/', 'http://2130706433:32123/',
    'http://[::1]:32123/', 'http://127.0.0.1:032123/', 'http://127.0.0.1:1023/',
    'http://127.0.0.1:65536/', 'http://127.0.0.1:32123', 'http://u:p@127.0.0.1:32123/',
    'http://127.0.0.1:32123/?query', 'http://127.0.0.1:32123/#hash', 'http://127.0.0.1:32123//',
    'http://127.0.0.1:32123/%2e', 'http://127.0.0.1:32123/\r', 'file:///index.html',
  ]) assert.throws(() => createStaticTargets({ dataRoot, targets: [{ url: local, pages: localPages }, { url, pages: ['/'] }] }), Error, url);
  for (const url of ['html://UPPER/', 'html://slug:32123/', 'html://a//b', 'html://a/%2f', 'html://-slug/', 'html://slug-/']) {
    assert.throws(() => createStaticTargets({ dataRoot, targets: [{ url, pages: { '/': 'index.html' } }] }), Error, url);
  }
  for (const pages of [[], ['/help'], ['/', '/'], ['/', '//other'], ['/', '/a/../b'], ['/', '/a/b'], ['/', '/help?x=1'], { '/': 'index.html' }]) {
    assert.throws(() => createStaticTargets({ dataRoot, targets: [{ url: 'http://127.0.0.1:32123/', pages }] }));
  }
  for (const pages of [['/home.html'], {}, { '/help': 'help.html' }, { '/home.html': '../index.html' },
    { '/home.html': 'sub/index.html' }, { '/home.html': 'index.txt' }]) {
    assert.throws(() => createStaticTargets({ dataRoot, targets: [{ url: local, pages }] }));
  }
  assert.throws(() => createStaticTargets({ dataRoot, targets: [{ url: local, pages: localPages }, { url: local, pages: localPages }] }));
  assert.throws(() => createStaticTargets({ dataRoot, targets: null }));
});

test('rejects insecure directories and symbolic or hard-linked files', async t => {
  const { createStaticTargets } = await staticTargets();
  const options = await privateTargets(t);
  const { directory, dataRoot } = options;
  const filename = join(directory, 'index.html');
  const outside = join(dataRoot, 'outside.html');
  await chmod(directory, 0o755);
  await assert.rejects(async () => createStaticTargets(options).snapshot(local));
  await chmod(directory, 0o700);
  await rename(directory, join(dataRoot, 'moved'));
  await symlink('moved', directory);
  await assert.rejects(async () => createStaticTargets(options).snapshot(local));
  await rm(directory);
  await rename(join(dataRoot, 'moved'), directory);
  await rename(filename, outside);
  await symlink(outside, filename);
  await assert.rejects(async () => createStaticTargets(options).snapshot(local));
  await rm(filename);
  await link(outside, filename);
  await assert.rejects(async () => createStaticTargets(options).snapshot(local));
});

test('checks pinned bytes and rejects same-content file replacement', async t => {
  const { createStaticTargets } = await staticTargets();
  const options = await privateTargets(t);
  const target = createStaticTargets(options);
  const helpPath = join(options.directory, 'help.html');
  await target.snapshot(local);
  await writeFile(helpPath, '<h1>Hack</h1>');
  await assert.rejects(target.snapshot(local));
  await writeFile(helpPath, '<h1>Help</h1>');
  await target.snapshot(local);
  await rename(helpPath, join(options.directory, 'original.html'));
  await writeFile(helpPath, '<h1>Help</h1>');
  await assert.rejects(target.snapshot(local));
});

test('snapshots a marked HTTP fixture using only exact approved GET paths and fixed headers', async t => {
  const { createStaticTargets } = await staticTargets();
  const seen = [];
  const base = await serve(t, (req, res) => {
    seen.push([req.method, req.url, req.headers]);
    res.writeHead(200, fixtureHeaders).end(req.url === '/start' ? '<a href="/not-approved">Link</a>' : '<h1>Help</h1>');
  });
  const url = `${base}/start`;
  const target = createStaticTargets({ targets: [{ url, pages: ['/start', '/help'] }] });
  assert.equal(target.has(url), true);
  for (const unauthorized of [`${base}/help`, `${base}/not-approved`, `${url}?query`, `${url}#hash`, url.replace('127.0.0.1', 'localhost'),
    url.replace('127.0.0.1', 'user:pass@127.0.0.1'), url.replace('/start', '/%73tart')]) {
    assert.equal(target.has(unauthorized), false, unauthorized);
    await assert.rejects(target.snapshot(unauthorized));
  }
  assert.equal(seen.length, 0);
  const result = await target.snapshot(url, { headers: { authorization: 'test-token', cookie: 'test-cookie', 'x-extra': 'extra' } });
  assert.deepEqual(result, { pathname: '/start', pages: new Map([
    ['/start', Buffer.from('<a href="/not-approved">Link</a>')], ['/help', Buffer.from('<h1>Help</h1>')],
  ]) });
  assert.deepEqual(seen.map(([method, url]) => [method, url]), [['GET', '/start'], ['GET', '/help']]);
  for (const [, , headers] of seen) {
    assert.equal(headers.host, base.slice('http://'.length));
    assert.equal(headers.authorization, undefined);
    assert.equal(headers.cookie, undefined);
    assert.equal(headers['x-extra'], undefined);
    assert.equal(headers['proxy-authorization'], undefined);
  }
});

test('fails closed on redirects without requesting the redirect destination', async t => {
  const { createStaticTargets } = await staticTargets();
  const seen = [];
  const base = await serve(t, (req, res) => {
    seen.push(req.url);
    if (req.url === '/') res.writeHead(302, { ...fixtureHeaders, Location: '/redirected' }).end();
    else res.writeHead(200, fixtureHeaders).end('<h1>Redirect destination</h1>');
  });
  const url = `${base}/`;
  const target = createStaticTargets({ targets: [{ url, pages: ['/', '/redirected'] }] });
  await assert.rejects(target.snapshot(url));
  assert.deepEqual(seen, ['/']);
});

test('rejects unmarked, ambiguous, non-HTML, compressed, or cookie-setting HTTP responses', async t => {
  const { createStaticTargets } = await staticTargets();
  let status = 200;
  let headers;
  const base = await serve(t, (_req, res) => res.writeHead(status, headers).end('<h1>Test</h1>'));
  const url = `${base}/`;
  const target = createStaticTargets({ targets: [{ url, pages: ['/'] }] });
  for (const [code, responseHeaders] of [
    [200, { 'Content-Type': 'text/html' }],
    [200, { 'Content-Type': 'text/html', 'X-UI-Testing-Target': 'dynamic' }],
    [200, { 'Content-Type': 'text/html', 'X-UI-Testing-Target': ['static-v1', 'static-v1'] }],
    [200, { ...fixtureHeaders, 'Content-Type': 'text/htmlx' }],
    [200, { ...fixtureHeaders, 'Content-Type': ['text/html', 'application/json'] }],
    [200, { ...fixtureHeaders, 'Content-Encoding': 'gzip' }],
    [200, { ...fixtureHeaders, 'Set-Cookie': 'sid=local-test' }],
    [404, fixtureHeaders],
  ]) {
    status = code;
    headers = responseHeaders;
    await assert.rejects(target.snapshot(url));
  }
});

test('does not truncate forbidden HTTP headers beyond the default header-count limit', async t => {
  const { createStaticTargets } = await staticTargets();
  const base = await serve(t, (_req, res) => {
    // All headers fit in the byte budget, but the final cookie arrives after 2,000 fields.
    const padding = Array.from({ length: 2010 }, () => ['x', '']).flat();
    res.writeHead(200, [
      'Content-Type', 'text/html', 'X-UI-Testing-Target', 'static-v1',
      ...padding, 'Set-Cookie', 'sid=local-test',
    ]).end('<h1>Test</h1>');
  });
  const url = `${base}/`;
  const target = createStaticTargets({ targets: [{ url, pages: ['/'] }] });
  await assert.rejects(target.snapshot(url));
});

test('rejects oversized HTML pages and aggregate snapshots', async t => {
  const { createStaticTargets } = await staticTargets();
  const options = await privateTargets(t);
  await writeFile(join(options.directory, 'help.html'), Buffer.alloc(1024 * 1024));
  await assert.rejects(async () => createStaticTargets(options).snapshot(local));

  const base = await serve(t, (req, res) => {
    res.writeHead(200, fixtureHeaders);
    if (req.url === '/oversized') {
      res.write(Buffer.alloc(512 * 1024)); // No Content-Length: enforce the streaming limit.
      res.end(Buffer.alloc(512 * 1024));
    } else res.end(Buffer.alloc(120 * 1024));
  });
  const oversized = `${base}/oversized`, aggregate = `${base}/aggregate`;
  const target = createStaticTargets({ targets: [
    { url: oversized, pages: ['/oversized'] },
    { url: aggregate, pages: ['/aggregate', '/a', '/b', '/c', '/d', '/e'] },
  ] });
  await assert.rejects(target.snapshot(oversized));
  await assert.rejects(target.snapshot(aggregate));
});

test('pre-aborted snapshots issue no request and in-flight cancellation closes the connection', { timeout: 6000 }, async t => {
  const { createStaticTargets } = await staticTargets();
  let requestCount = 0, receive, close;
  const received = new Promise(resolve => { receive = resolve; });
  const closed = new Promise(resolve => { close = resolve; });
  const base = await serve(t, (_req, res) => {
    requestCount++;
    res.on('close', close);
    res.writeHead(200, fixtureHeaders).write('<h1>Pending</h1>');
    receive();
  });
  const url = `${base}/`;
  const target = createStaticTargets({ targets: [{ url, pages: ['/'] }] });
  const reason = new Error('cancelled by caller');
  await assert.rejects(target.snapshot(url, { signal: AbortSignal.abort(reason) }), error => error === reason);
  assert.equal(requestCount, 0);
  const controller = new AbortController();
  const pending = target.snapshot(url, { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error === reason);
  await received;
  controller.abort(reason);
  await rejected;
  await closed;
  assert.equal(requestCount, 1);
});

test('limits the total HTTP snapshot duration even when each page responds within its own deadline', { timeout: 8000 }, async t => {
  const { createStaticTargets } = await staticTargets();
  const seen = [];
  const base = await serve(t, (req, res) => {
    seen.push(req.url);
    const timer = setTimeout(() => res.writeHead(200, fixtureHeaders).end('<h1>Slow page</h1>'), 1100);
    res.once('close', () => clearTimeout(timer));
  });
  const url = `${base}/`;
  const target = createStaticTargets({ targets: [{ url, pages: ['/', '/two', '/three', '/four', '/five'] }] });
  await assert.rejects(target.snapshot(url), { name: 'TimeoutError' });
  assert.deepEqual(seen, ['/', '/two', '/three', '/four']);
});

test('a trickling HTTP body still reaches a wall-clock response deadline', { timeout: 6000 }, async t => {
  const { createStaticTargets } = await staticTargets();
  const base = await serve(t, (_req, res) => {
    res.writeHead(200, fixtureHeaders).write('<h1>Pending</h1>');
    const interval = setInterval(() => res.write(' '), 30);
    res.once('close', () => clearInterval(interval));
  });
  const url = `${base}/`;
  const target = createStaticTargets({ targets: [{ url, pages: ['/'] }] });
  await assert.rejects(target.snapshot(url), { name: 'TimeoutError' });
});
