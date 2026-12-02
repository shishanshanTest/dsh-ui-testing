import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEvidenceStore } from '../src/explorer/evidence.js';
import test from 'node:test';
import { BrowserManager } from '../src/browser/manager.js';
import { explore } from '../src/explorer/engine.js';

// This checks the engine/manager boundary with on-disk fixtures and a test observer.
// Regex here is only fixture plumbing, not production DOM/AX extraction.
test('standalone manager and explorer traverse the local HTML fixtures and close once', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ui-testing-fixture-unit-')));
  t.after(() => rm(root, { recursive: true }));
  const evidence = await createEvidenceStore(root);
  const base = 'http://127.0.0.1:44101';
  const sources = new Map(await Promise.all([
    [`${base}/`, 'index.html'], [`${base}/details`, 'details.html'],
  ].map(async ([url, file]) => [url, await readFile(new URL(`./fixtures/explorer/${file}`, import.meta.url), 'utf8')])));
  let closed = 0;
  const visits = [];
  const manager = new BrowserManager({
    async open() { return {
      async observe(url) {
        const html = sources.get(url);
        assert.ok(html, 'no unlisted locations are observed');
        visits.push(url);
        return {
          url, title: html.match(/<title>([^<]+)<\/title>/)[1],
          dom: html.match(/<h1>([^<]+)<\/h1>/)[1], accessibility: '', controls: [],
          links: [...html.matchAll(/<a href="([^"]+)"/g)].map(([, href]) => new URL(href, url).href),
          png: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=', 'base64'),
        };
      },
      async close() { closed++; return { confirmed: true }; },
    }; },
  });
  const result = await explore({ manager, startUrl: `${base}/`, allowedUrls: [...sources.keys()], maxPages: 5, evidence });
  assert.deepEqual(visits, [`${base}/`, `${base}/details`]);
  assert.deepEqual(result.pages.map(page => page.title), ['UI Testing Fixture', 'Fixture Details']);
  for (const page of result.pages) {
    assert.equal(page.artifacts.length, 4);
    for (const artifact of page.artifacts) assert.equal((await readFile(join(evidence.runDirectory, artifact.filename))).byteLength, artifact.sizeBytes);
  }
  assert.equal(result.pages.length, 2);
  assert.equal(result.edges.length, 2);
  const persisted = JSON.parse(await readFile(join(evidence.runDirectory, 'result.json'), 'utf8'));
  assert.deepEqual(persisted.edges, result.edges);
  assert.deepEqual(persisted.pages.map(page => page.title), ['UI Testing Fixture', 'Fixture Details']);
  assert.equal(closed, 1);
  assert.deepEqual(manager.status(), { state: 'idle' });
});
