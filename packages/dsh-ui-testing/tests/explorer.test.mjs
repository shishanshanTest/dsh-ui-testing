import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const engine = () => import('../src/explorer/engine.js');
const store = () => import('../src/explorer/evidence.js');
const startUrl = 'http://127.0.0.1:8080/index.html';
const detailsUrl = 'http://127.0.0.1:8080/details.html';
const otherUrl = 'http://127.0.0.1:8080/other.html';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGP4/x8AAwAB//wl3FEAAAAASUVORK5CYII=', 'base64');

const run = async options => (await engine()).explore({ allowedUrls: [startUrl, detailsUrl, otherUrl], ...options });

function observation(url, extra = {}) {
  return {
    url, title: 'Fixture', dom: '<main>Fixture</main>',
    accessibility: { role: 'main', name: 'Fixture' },
    controls: [{ role: 'button', name: 'Inspect only' }], links: [], png, ...extra,
  };
}

function fakeManager(observe, { release = () => {}, signal } = {}) {
  const visits = [];
  let releases = 0;
  return {
    visits,
    get releases() { return releases; },
    async acquire(options) {
      assert.equal(options.signal, signal);
      return {
        async observe(url, options) {
          assert.equal(options.signal, signal);
          visits.push(url);
          return observe(url);
        },
        async release() { releases++; return release(); },
      };
    },
  };
}

async function tempRoot(t) {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'explorer-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const discardEvidence = { async writeObservation() { return []; } };

test('keeps discovered edges distinct from pages and never follows malformed, off-origin or repeated links', async () => {
  const manager = fakeManager(url => observation(url, { links: url === startUrl ? [
    undefined, {}, { href: null }, '', ' \t ', 'http://[broken', 'https://example.test/',
    'http:missing-slashes', 'http:/missing-slash', '/bad-percent%zz', '/bad\\separator',
    'http://127.0.0.1:8081/details.html', 'http://localhost:8080/details.html',
    '//user:password@127.0.0.1:8080/details.html', 'javascript:void(0)',
    { href: './details.html#section' }, detailsUrl, otherUrl,
  ] : [startUrl] }));
  const result = await run({ manager, startUrl, evidence: discardEvidence, maxPages: 2 });

  assert.deepEqual(manager.visits, [startUrl, detailsUrl]);
  assert.deepEqual(result.pages.map(page => page.url), [startUrl, detailsUrl]);
  assert.deepEqual(result.edges, [
    { from: startUrl, to: detailsUrl }, { from: startUrl, to: otherUrl },
    { from: detailsUrl, to: startUrl },
  ]);
  assert.equal(manager.releases, 1);
});

test('skips malformed links that the WHATWG parser would repair into navigable URLs', async () => {
  const manager = fakeManager(url => observation(url, { links: ['http:wrong', 'http:/wrong', '/bad%zz', '/bad\\separator'] }));
  const { pages, edges } = await run({ manager, startUrl, evidence: discardEvidence });
  assert.deepEqual(edges, []);
  assert.deepEqual(pages.map(page => page.url), [startUrl]);
});

test('records an otherwise valid link as discovery without navigating outside the exact configured list', async () => {
  const manager = fakeManager(url => observation(url, { links: [otherUrl, detailsUrl] }));
  const { pages, edges } = await run({ manager, startUrl, evidence: discardEvidence, allowedUrls: [startUrl, detailsUrl] });
  assert.deepEqual(manager.visits, [startUrl, detailsUrl]);
  assert.deepEqual(pages.map(page => page.url), [startUrl, detailsUrl]);
  assert.ok(edges.some(edge => edge.from === startUrl && edge.to === otherUrl));
});

test('suppresses equivalent states without discarding distinct observed URLs or including PNG in identity', async t => {
  const { createEvidenceStore } = await store();
  const evidence = await createEvidenceStore(await tempRoot(t));
  const secondPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=', 'base64');
  const manager = fakeManager(url => observation(url, url === detailsUrl ? {
    title: ' Fixture ', dom: ' <main>Fixture</main>\r\n',
    accessibility: { name: 'Fixture', role: 'main' }, links: [otherUrl, startUrl, detailsUrl], png: secondPng,
  } : {
    links: [detailsUrl, otherUrl, startUrl],
    ...(url === otherUrl ? { controls: [{ role: 'button', name: 'Different' }] } : {}),
  }));
  const { pages, states } = await run({ manager, startUrl, evidence });
  assert.equal(pages.length, 3);
  assert.equal(states.length, 2);
  assert.match(pages[0].stateHash, /^[a-f0-9]{64}$/);
  assert.equal(pages[0].stateHash, pages[1].stateHash);
  assert.notEqual(pages[0].stateHash, pages[2].stateHash);
  assert.deepEqual(states.map(state => state.hash), [pages[0].stateHash, pages[2].stateHash]);
  const screenshot = page => page.artifacts.find(artifact => artifact.kind === 'png');
  assert.notEqual(screenshot(pages[0]).sha256, screenshot(pages[1]).sha256);
});

test('rejects unsafe start URLs and invalid budgets before acquiring a lease', async () => {
  const manager = { acquire() { assert.fail('should not acquire'); } };
  for (const url of ['http://192.168.1.1/', 'http://localhost.example.test/', 'http://user@127.0.0.1/', 'file:///index.html', '/index.html']) {
    await assert.rejects(run({ manager, startUrl: url, evidence: discardEvidence }), /loopback/);
  }
  for (const allowedUrls of [undefined, [], [detailsUrl], [startUrl, 'http://127.0.0.1:8081/']]) {
    await assert.rejects(run({ manager, startUrl, allowedUrls, evidence: discardEvidence }), /allowedUrls/);
  }
  for (const maxPages of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(run({ manager, startUrl, maxPages, evidence: discardEvidence }), /maxPages/);
  }
});

test('rejects an unexpected observed URL before storing evidence or following its links', async () => {
  const manager = fakeManager(() => observation(detailsUrl, { links: [otherUrl] }));
  const evidence = { writeObservation() { assert.fail('should not store evidence'); } };
  await assert.rejects(run({ manager, startUrl, evidence }), /unexpected URL/i);
  assert.deepEqual(manager.visits, [startUrl]);
  assert.equal(manager.releases, 1);
});

test('awaits confirmed lease release and propagates a standalone cleanup failure', async () => {
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const manager = fakeManager(url => observation(url), { release: () => { entered.resolve(); return release.promise; } });
  const result = run({ manager, startUrl, evidence: discardEvidence });
  let settled = false;
  void result.then(() => { settled = true; }, () => { settled = true; });
  await entered.promise;
  await new Promise(setImmediate);
  assert.equal(settled, false);
  const failure = new Error('release could not confirm cleanup');
  release.reject(failure);
  await assert.rejects(result, error => error === failure);
  assert.equal(manager.releases, 1);
});

test('preserves observation and evidence failures alongside cleanup failures', async () => {
  const releaseError = new Error('release failed');
  for (const stage of ['observation', 'evidence']) {
    const primary = new Error(`${stage} failed`);
    const manager = fakeManager(url => {
      if (stage === 'observation') throw primary;
      return observation(url, { links: [detailsUrl] });
    }, { release: () => { throw releaseError; } });
    const evidence = { async writeObservation() {
      assert.equal(stage, 'evidence');
      throw primary;
    } };
    await assert.rejects(run({ manager, startUrl, evidence }), error => {
      assert.ok(error instanceof AggregateError);
      assert.deepEqual(error.errors, [primary, releaseError]);
      return true;
    });
    assert.deepEqual(manager.visits, [startUrl]);
    assert.equal(manager.releases, 1);
  }
});

test('preserves the original evidence error when release succeeds', async () => {
  const primary = new Error('write failed');
  const manager = fakeManager(url => observation(url));
  const evidence = { async writeObservation() { throw primary; } };
  await assert.rejects(run({ manager, startUrl, evidence }), error => error === primary);
  assert.equal(manager.releases, 1);
});

test('does not acquire after pre-cancellation and releases when observe aborts', async () => {
  const reason = new Error('cancelled');
  const aborted = AbortSignal.abort(reason);
  await assert.rejects(run({
    manager: { acquire() { assert.fail('should not acquire'); } }, startUrl, signal: aborted, evidence: discardEvidence,
  }), error => error === reason);
  const controller = new AbortController();
  const manager = fakeManager(url => {
    controller.abort(reason);
    return observation(url, { links: [detailsUrl] });
  }, { signal: controller.signal });
  const evidence = { writeObservation() { assert.fail('should not store evidence after cancellation'); } };
  await assert.rejects(run({ manager, startUrl, signal: controller.signal, evidence }), error => error === reason);
  assert.deepEqual(manager.visits, [startUrl]);
  assert.equal(manager.releases, 1);
});

test('preserves cancellation that arrives while release is pending, even if cleanup also fails', async () => {
  const controller = new AbortController();
  const entered = Promise.withResolvers();
  const release = Promise.withResolvers();
  const manager = fakeManager(url => observation(url), {
    signal: controller.signal, release: () => { entered.resolve(); return release.promise; },
  });
  const result = run({ manager, startUrl, signal: controller.signal, evidence: discardEvidence });
  await entered.promise;
  const reason = new Error('cancelled during cleanup');
  const releaseError = new Error('cleanup not confirmed');
  controller.abort(reason);
  release.reject(releaseError);
  await assert.rejects(result, error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [reason, releaseError]);
    return true;
  });
});

test('reserves isolated runs and writes fixed artifact types with byte-accurate metadata', async t => {
  const { createEvidenceStore } = await store();
  const root = await tempRoot(t);
  const [first, second] = await Promise.all([createEvidenceStore(root), createEvidenceStore(root)]);
  assert.notEqual(first.runId, second.runId);
  assert.equal(dirname(first.runDirectory), root);
  assert.deepEqual((await readdir(root)).sort(), [first.runId, second.runId].sort());
  const sample = observation('../../escape.html', { title: '../escape', dom: '<main>你好</main>', path: '../escape' });
  const artifacts = await first.writeObservation(sample);
  assert.deepEqual(artifacts.map(artifact => [artifact.kind, artifact.filename, artifact.mediaType]), [
    ['dom', 'page-0001-dom.txt', 'text/plain'],
    ['accessibility', 'page-0001-accessibility.json', 'application/json'],
    ['controls', 'page-0001-controls.json', 'application/json'],
    ['png', 'page-0001-screenshot.png', 'image/png'],
  ]);
  assert.deepEqual((await readdir(first.runDirectory)).sort(), [...artifacts.map(artifact => artifact.filename), 'page-0001-manifest.json'].sort());
  for (const artifact of artifacts) {
    const bytes = await readFile(join(first.runDirectory, artifact.filename));
    assert.equal(artifact.sizeBytes, bytes.length);
    assert.equal(artifact.sha256, createHash('sha256').update(bytes).digest('hex'));
  }
  const manifest = JSON.parse(await readFile(join(first.runDirectory, 'page-0001-manifest.json'), 'utf8'));
  assert.deepEqual(manifest.artifacts, artifacts);
  assert.equal(await readFile(join(first.runDirectory, 'page-0001-dom.txt'), 'utf8'), sample.dom);
  assert.deepEqual(await readFile(join(first.runDirectory, 'page-0001-screenshot.png')), png);
  assert.deepEqual(await readdir(second.runDirectory), []);
});

test('persists a bounded navigation manifest only after release is confirmed', async t => {
  const { createEvidenceStore } = await store();
  const evidence = await createEvidenceStore(await tempRoot(t));
  const manager = fakeManager(url => observation(url, { title: '../title', links: [detailsUrl] }), {
    async release() { assert.ok(!(await readdir(evidence.runDirectory)).includes('result.json')); },
  });
  const result = await run({ manager, startUrl, evidence, maxPages: 1 });
  const manifest = JSON.parse(await readFile(join(evidence.runDirectory, 'result.json'), 'utf8'));
  assert.deepEqual(manifest, {
    schemaVersion: 1,
    pages: [{ url: startUrl, title: '../title', stateHash: result.pages[0].stateHash, evidenceManifest: 'page-0001-manifest.json' }],
    edges: [{ from: startUrl, to: detailsUrl }],
  });
  await assert.rejects(evidence.writeResult(result), { code: 'EEXIST' });
});

test('does not commit a navigation manifest after unconfirmed cleanup', async t => {
  const { createEvidenceStore } = await store();
  const evidence = await createEvidenceStore(await tempRoot(t));
  const cause = new Error('not confirmed');
  const manager = fakeManager(url => observation(url), { release() { throw cause; } });
  await assert.rejects(run({ manager, startUrl, evidence }), error => error === cause);
  const names = await readdir(evidence.runDirectory);
  assert.ok(names.includes('page-0001-manifest.json'));
  assert.ok(!names.includes('result.json'));
});

test('propagates failure from the optional result writer after confirmed cleanup', async () => {
  const cause = new Error('manifest write failed');
  const manager = fakeManager(url => observation(url));
  const evidence = { ...discardEvidence, async writeResult() { assert.equal(manager.releases, 1); throw cause; } };
  await assert.rejects(run({ manager, startUrl, evidence }), error => error === cause);
});

test('rejects unsafe evidence roots, invalid artifacts, and oversize content', async t => {
  const { createEvidenceStore } = await store();
  const root = await tempRoot(t);
  const target = join(root, 'target');
  const alias = join(root, 'alias');
  await mkdir(target);
  await symlink(target, alias);
  await assert.rejects(createEvidenceStore(alias), /evidence root/i);
  const evidence = await createEvidenceStore(target);
  await assert.rejects(evidence.writeObservation(observation(startUrl, { png: Buffer.from('not a PNG') })), /PNG/);
  const corrupt = Buffer.from(png);
  corrupt[44] ^= 1;
  await assert.rejects(evidence.writeObservation(observation(startUrl, { png: corrupt })), /PNG/);
  await assert.rejects(evidence.writeObservation(observation(startUrl, { dom: 'x'.repeat(16 * 1024 * 1024) })), /size|limit/i);
  assert.deepEqual(await readdir(evidence.runDirectory), []);
});

test('does not overwrite a file pre-existing at a reserved artifact name', async t => {
  const { createEvidenceStore } = await store();
  const evidence = await createEvidenceStore(await tempRoot(t));
  const target = join(evidence.runDirectory, 'page-0001-dom.txt');
  await writeFile(target, 'keep existing bytes', { flag: 'wx' });
  await assert.rejects(evidence.writeObservation(observation(startUrl)), { code: 'EEXIST' });
  assert.equal(await readFile(target, 'utf8'), 'keep existing bytes');
  assert.deepEqual(await readdir(evidence.runDirectory), ['page-0001-dom.txt']);
});
