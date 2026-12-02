import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = path => JSON.parse(read(path));

test('bundle opts in to one matching package row and ships both Remote faces', () => {
  const manifest = json('package.json');
  assert.equal(manifest.engines.dsh, '0.2.2-rc.5');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.match(read('cordis.patch.yml'), /^- insert:\n    - id: ui-testing\n      name: dsh-ui-testing\n$/);
  for (const [key, target] of Object.entries(manifest.exports)) {
    for (const language of key.includes('*') ? ['en','zh'] : ['']) {
      assert.ok(statSync(new URL(`../${target.replace(/^\.\//,'').replace('*',language)}`, import.meta.url)).isFile());
    }
  }
  assert.equal(manifest.scripts.prepare, undefined);
  assert.equal(manifest.scripts.postinstall, undefined);
  assert.equal(json('locale/zh.json').meta.title, 'UI Testing');
  assert.match(read('icon.svg'), /^<svg\b/);
});
