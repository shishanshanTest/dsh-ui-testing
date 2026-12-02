import test from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPrivatePlaywright, verifyBrowserCache } from '../src/browser/runtime-dependencies.js';

test('product loads verified Core by a canonical private entry, not by package lookup', () => {
  const { chromium, identity } = loadPrivatePlaywright();
  assert.equal(identity.version, '1.59.1');
  assert.equal(identity.entry, realpathSync(fileURLToPath(new URL('../vendor/playwright-core/1.59.1/index.js', import.meta.url))));
  assert.match(identity.manifestSha256, /^[0-9a-f]{64}$/);
  assert.equal(typeof chromium.launchServer, 'function');
  assert.equal(typeof chromium.connect, 'function');
  assert.deepEqual(identity.revisions, { chromium: '1217', ffmpeg: '1011' });
});

test('foreign browser executable is rejected before use', async () => {
  await assert.rejects(verifyBrowserCache({executable: '/usr/bin/true'}), {code:'BROWSER_PATH_MISMATCH'});
});
