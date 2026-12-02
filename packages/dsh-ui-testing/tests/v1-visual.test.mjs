import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { test } from 'node:test';
import { validatePng } from '../src/explorer/png.js';
import { createVisualStore } from '../src/visual/index.js';
const identity = {
  stateId: 'catalog-closed', viewport: { width: 2, height: 1, dpr: 1 }, fixtureVersion: 'catalog-v1',
  browserVersion: 'Chromium-145', fontVersion: 'fixture-fonts-v1',
};
const projectId = 'fixture-project';
const white = [255, 255, 255, 255];
const black = [0, 0, 0, 255];
const red = [230, 10, 10, 255];

function pngChunk(kind, payload) {
  const chunk = Buffer.alloc(12 + payload.length);
  chunk.writeUInt32BE(payload.length, 0);
  chunk.write(kind, 4);
  payload.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return chunk;
}

function fixturePng(pixels, { color = 6, filter = 0, level = 6, transparency } = {}) {
  const dimensions = Buffer.from([0, 0, 0, pixels.length, 0, 0, 0, 1, 8, color, 0, 0, 0]);
  const channels = color === 6 ? 4 : 3;
  const raw = pixels.flatMap(pixel => pixel.slice(0, channels));
  const filtered = filter === 1 ? raw.map((value, i) => (value - (raw[i - channels] ?? 0)) & 255) : raw;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', dimensions),
    ...(transparency ? [pngChunk('tRNS', transparency)] : []),
    pngChunk('IDAT', deflateSync(Buffer.from([filter, ...filtered]), { level })), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const baselinePng = fixturePng([white, black]);
const changedPng = fixturePng([white, red]);

async function rootFor(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'dsh-visual-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function setup(t, options = {}) {
  const root = await rootFor(t);
  return { root, store: await createVisualStore({ root, projectId, ...options }) };
}

async function approved(store, capture = { identity, png: baselinePng }) {
  const { baselineId } = await store.createBaseline(capture);
  return store.confirmBaseline({ baselineId, approvedBy: 'local-reviewer' });
}

test('keeps pending and explicitly approved baseline versions after reopening the project', async t => {
  const { root, store } = await setup(t);
  const first = await store.createBaseline({ identity, png: baselinePng });
  assert.equal(first.version, 1);
  assert.equal(first.status, 'pending');
  assert.equal(first.approvedBy, undefined);
  assert.equal((await store.compare({ baselineId: first.baselineId, identity, png: baselinePng })).status, 'unapproved');
  await assert.rejects(store.confirmBaseline({ baselineId: first.baselineId }), /approvedBy/);
  assert.equal((await store.history())[0].status, 'pending');

  const reopened = await createVisualStore({ root, projectId });
  const confirmed = await reopened.confirmBaseline({ baselineId: first.baselineId, approvedBy: 'qa-user' });
  assert.equal(confirmed.status, 'approved');
  assert.equal(confirmed.approvedBy, 'qa-user');
  assert.ok(Number.isFinite(Date.parse(confirmed.approvedAt)));
  await assert.rejects(store.confirmBaseline({ baselineId: first.baselineId, approvedBy: 'other-user' }), /already approved/);
  const second = await reopened.createBaseline({ identity, png: changedPng });
  assert.equal(second.version, 2);
  assert.notEqual(second.baselineId, first.baselineId);
  assert.deepEqual(await store.history(), [confirmed, second]);
  assert.deepEqual(await reopened.readEvidence(first.imageRef), baselinePng);
  assert.equal((await store.compare({ baselineId: first.baselineId, identity, png: baselinePng })).status, 'match');
  assert.equal((await store.compare({ baselineId: second.baselineId, identity, png: changedPng })).status, 'unapproved');
});

test('compares decoded pixels regardless of compression, filter and RGB/RGBA encoding', async t => {
  const { store } = await setup(t);
  const { baselineId } = await approved(store);
  const reencoded = fixturePng([white, black], { color: 2, filter: 1, level: 0 });
  assert.notDeepEqual(reencoded, baselinePng);
  const result = await store.compare({ baselineId, identity: { fixtureVersion: identity.fixtureVersion, ...identity }, png: reencoded });
  assert.equal(result.status, 'match');
  assert.equal(result.changedPixels, 0);
  assert.equal(result.comparedPixels, 2);
  assert.equal(result.diffRatio, 0);
  assert.equal(result.bounds, null);
  assert.equal(result.diffImageRef, undefined);
  assert.deepEqual(await store.readEvidence(result.actualImageRef), reencoded);
});

test('accounts for keyed transparency and ignores hidden RGB of fully transparent pixels', async t => {
  const { store } = await setup(t);
  const keyed = Buffer.from([0, 230, 0, 10, 0, 10]);
  const standardPng = fixturePng([white, red], { color: 2, transparency: keyed });
  const { baselineId } = await approved(store, { identity, png: standardPng });
  const actual = fixturePng([white, [7, 19, 22, 0]]);
  assert.equal((await store.compare({ baselineId, identity, png: actual })).status, 'match');
});

test('rejects invalid keyed transparency before reserving a baseline slot', async t => {
  const { store } = await setup(t, { budget: { maxBaselines: 1 } });
  const invalid = fixturePng([white, red], { transparency: Buffer.alloc(6) });
  await assert.rejects(store.createBaseline({ identity, png: invalid }), /transparency/);
  assert.equal((await store.createBaseline({ identity, png: baselinePng })).version, 1);
});

test('writes original PNGs and a visible deterministic diff for the changed area', async t => {
  const { root, store } = await setup(t);
  const approvedBaseline = await approved(store);
  const comparison = { baselineId: approvedBaseline.baselineId, identity, png: changedPng };
  const result = await store.compare(comparison);
  assert.equal(result.status, 'different');
  assert.equal(result.changedPixels, 1);
  assert.equal(result.comparedPixels, 2);
  assert.equal(result.diffRatio, 0.5);
  assert.deepEqual(result.bounds, { x: 1, y: 0, width: 1, height: 1 });
  const reopened = await createVisualStore({ root, projectId });
  assert.deepEqual(await reopened.readEvidence(result.baselineImageRef), baselinePng);
  assert.deepEqual(await reopened.readEvidence(result.actualImageRef), changedPng);
  const diff = await reopened.readEvidence(result.diffImageRef);
  validatePng(diff);
  const dataSize = diff.readUInt32BE(33);
  assert.deepEqual([...inflateSync(diff.subarray(41, 41 + dataSize))], [0, 0, 0, 0, 0, 255, 0, 255, 255]);
  const repeated = await reopened.compare(comparison);
  assert.deepEqual(await reopened.readEvidence(repeated.diffImageRef), diff);
  assert.deepEqual(await reopened.history(), [approvedBaseline]);
});

test('refuses cross-state same-page, viewport, fixture, environment and mask comparisons', async t => {
  const { store } = await setup(t);
  const { baselineId } = await approved(store);
  // These stable fixture state IDs describe the closed and expanded states at one URL.
  for (const [field, value] of [
    ['stateId', 'catalog-expanded'], ['viewport', { width: 1, height: 1, dpr: 2 }], ['fixtureVersion', 'catalog-v2'],
    ['browserVersion', 'Chromium-146'], ['fontVersion', undefined], ['masks', [{ x: 1, y: 0, width: 1, height: 1 }]],
  ]) {
    const result = await store.compare({ baselineId, identity: { ...identity, [field]: value }, png: baselinePng });
    assert.equal(result.status, 'incompatible', field);
    assert.deepEqual(result.mismatches, [field]);
    assert.equal(result.diffImageRef, undefined);
  }
  assert.equal((await store.compare({ baselineId, identity, png: fixturePng([white]) })).reason, 'imageDimensions');
});

test('identical declared masks remove their pixels from diff and denominator', async t => {
  const { store } = await setup(t);
  const masked = { ...identity, masks: [{ x: 1, y: 0, width: 1, height: 1 }] };
  const { baselineId } = await approved(store, { identity: masked, png: baselinePng });
  const result = await store.compare({ baselineId, identity: masked, png: changedPng });
  assert.equal(result.status, 'match');
  assert.equal(result.comparedPixels, 1);
  assert.equal(result.diffRatio, 0);
  await assert.rejects(store.createBaseline({ identity: { ...identity, masks: [{ x: 0, y: 0, width: 2, height: 1 }] }, png: baselinePng }), /all pixels/i);
});

test('rejects invalid capture identities, PNG and budgets before consuming capacity', async t => {
  const { store, root } = await setup(t, { budget: { maxBaselines: 1, maxComparisons: 1, maxImagePixels: 2 } });
  for (const variant of [
    { stateId: '' }, { fixtureVersion: {} }, { viewport: { width: 2, height: 1, dpr: Infinity } },
    { masks: [{ x: 2, y: 0, width: 1, height: 1 }] },
  ]) await assert.rejects(store.createBaseline({ identity: { ...identity, ...variant }, png: baselinePng }));
  await assert.rejects(store.createBaseline({ identity, png: Buffer.from('bad PNG') }), /PNG/);
  await assert.rejects(store.createBaseline({ identity, png: fixturePng([white]) }), /dimensions/i);
  await assert.rejects(store.createBaseline({ identity: { ...identity, viewport: { width: 3, height: 1, dpr: 1 } }, png: fixturePng([white, white, black]) }), /pixel budget/i);
  assert.deepEqual(await store.history(), []);
  const { baselineId } = await approved(store);
  await assert.rejects(store.createBaseline({ identity, png: baselinePng }), /baseline budget/i);
  await assert.rejects(store.compare({ baselineId, identity, png: Buffer.alloc(8 * 1024 * 1024 + 1) }), /byte budget/i);
  assert.equal((await store.compare({ baselineId, identity, png: baselinePng })).status, 'match');
  await assert.rejects(store.compare({ baselineId, identity, png: baselinePng }), /comparison budget/i);
  for (const budget of [{ maxBaselines: 0 }, { maxImageBytes: Infinity }, { maxComparisons: 1.5 }, { unsupported: 1 }]) {
    await assert.rejects(createVisualStore({ root, projectId, budget }), /budget/i);
  }
  const smallStore = await createVisualStore({ root, projectId: 'small-byte-project', budget: { maxImageBytes: baselinePng.length - 1 } });
  await assert.rejects(smallStore.createBaseline({ identity, png: baselinePng }), /byte budget/i);
});

test('isolates project storage and rejects traversal, symlinks, and altered evidence', async t => {
  const { store, root } = await setup(t);
  const first = await approved(store);
  const other = await createVisualStore({ root, projectId: 'other-project' });
  assert.deepEqual(await other.history(), []);
  await assert.rejects(other.confirmBaseline({ baselineId: first.baselineId, approvedBy: 'qa' }), /baseline/i);
  await assert.rejects(other.readEvidence(first.imageRef));
  await assert.rejects(createVisualStore({ root: 'relative', projectId }), /canonical/);
  await assert.rejects(createVisualStore({ root: `${root}/.`, projectId }), /canonical/);
  await assert.rejects(createVisualStore({ root, projectId: '../other-project' }), /projectId/);
  await assert.rejects(store.readEvidence({ ...first.imageRef, filename: '../secret.png' }), /evidence/i);
  await assert.rejects(store.readEvidence({ ...first.imageRef, entry: '../outside' }), /evidence/i);

  const linked = join(root, 'link');
  await symlink(root, linked, 'dir');
  await assert.rejects(createVisualStore({ root: linked, projectId }), /canonical/);
  const { artifactPath } = await findImage(root, first.imageRef);
  assert.equal((await stat(dirname(dirname(artifactPath)))).mode & 0o077, 0);
  assert.equal((await stat(artifactPath)).mode & 0o077, 0);
  const altered = Buffer.from(await readFile(artifactPath));
  altered[40] ^= 1;
  await writeFile(artifactPath, altered);
  await assert.rejects(store.readEvidence(first.imageRef), /SHA-256/);
  await assert.rejects(store.compare({ baselineId: first.baselineId, identity, png: baselinePng }), /SHA-256/);
  const outside = join(root, 'outside.png');
  await writeFile(outside, baselinePng);
  await rm(artifactPath);
  await symlink(outside, artifactPath);
  await assert.rejects(store.readEvidence(first.imageRef));
  assert.deepEqual(await readFile(outside), baselinePng);
});

async function findImage(root, { entry, runId, filename }) {
  for (const dir of await readdir(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const artifactPath = join(root, dir.name, entry, runId, filename);
    if (await stat(artifactPath).catch(error => { if (error.code !== 'ENOENT') throw error; })) return { artifactPath };
  }
  assert.fail('expected persisted project PNG');
}

test('does not reuse approval if recorded capture identity changes', async t => {
  const { root, store } = await setup(t);
  const first = await approved(store);
  const { artifactPath } = await findImage(root, first.imageRef);
  const metadataPath = join(dirname(dirname(artifactPath)), 'visual.json');
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
  metadata.identity.stateId = 'catalog-expanded';
  await writeFile(metadataPath, JSON.stringify(metadata));
  const reopened = await createVisualStore({ root, projectId });
  await assert.rejects(reopened.history(), /approval/i);
  await assert.rejects(reopened.compare({ baselineId: first.baselineId, identity: metadata.identity, png: baselinePng }), /approval/i);
});

test('rejects a writable-by-others project directory when reopened', async t => {
  const { root, store } = await setup(t);
  const { imageRef } = await store.createBaseline({ identity, png: baselinePng });
  const { artifactPath } = await findImage(root, imageRef);
  await chmod(dirname(dirname(dirname(artifactPath))), 0o777);
  await assert.rejects(createVisualStore({ root, projectId }), /private/i);
});

test('parallel reservations are distinct and an approval cannot be overwritten', async t => {
  const { store, root } = await setup(t);
  const secondStore = await createVisualStore({ root, projectId });
  const captures = await Promise.all([
    store.createBaseline({ identity, png: baselinePng }), secondStore.createBaseline({ identity, png: changedPng }),
  ]);
  assert.deepEqual((await store.history()).map(item => item.version), [1, 2]);
  const { baselineId } = captures[0];
  const decisions = await Promise.allSettled([
    store.confirmBaseline({ baselineId, approvedBy: 'approver-one' }),
    secondStore.confirmBaseline({ baselineId, approvedBy: 'approver-two' }),
  ]);
  assert.deepEqual(decisions.map(item => item.status).sort(), ['fulfilled', 'rejected']);
  assert.equal((await store.history()).find(item => item.baselineId === baselineId).approvedBy, decisions.find(item => item.status === 'fulfilled').value.approvedBy);
});
