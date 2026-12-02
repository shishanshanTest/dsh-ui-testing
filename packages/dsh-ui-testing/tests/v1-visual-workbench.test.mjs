import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { createVisualWorkbench } from '../src/host/visual-workbench.js';
const projectId = randomUUID();
const actorKey = 'qa-owner';
const viewport = { width: 1024, height: 768, dpr: 1 };
const capture = { runId: randomUUID(), stateHash: 'a'.repeat(64) };
const identity = { stateId: 'catalog-closed', viewport, fixtureVersion: 'library-v1', fontVersion: 'fixture-fonts-v1' };
const browserVersion = 'Chromium-145';
const fail = code => ({ ok: false, code });

function chunk(kind, data) {
  const bytes = Buffer.alloc(data.length + 12);
  bytes.writeUInt32BE(data.length);
  bytes.write(kind, 4);
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
  return bytes;
}
function makePng(pixel = 0) {
  const header = Buffer.from([0, 0, 4, 0, 0, 0, 3, 0, 8, 2, 0, 0, 0]);
  const rows = Buffer.alloc((3 * viewport.width + 1) * viewport.height);
  rows[1] = pixel;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
const png = makePng();
const changed = makePng(230);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const witness = async () => ({ identity, png });

async function setup(t) {
  const dataRoot = await mkdtemp(join(await realpath(tmpdir()), 'dsh-v1-visual-workbench-'));
  t.after(() => rm(dataRoot, { recursive: true, force: true }));
  const reopen = () => createVisualWorkbench({ dataRoot, browserVersion });
  const workbench = reopen();
  const dispatch = (op, args = {}, context = { actorKey, readCapture: witness }) => workbench.dispatch({ op, projectId, ...args }, context);
  return { dataRoot, dispatch, reopen };
}

async function ok(reply) {
  const result = await reply;
  assert.equal(result.ok, true, JSON.stringify(result));
  return result.value;
}

test('only the separately explicit confirmation approves and binds the server actor', async t => {
  const { dispatch, reopen } = await setup(t);
  assert.deepEqual(await ok(dispatch('visualHistory')), { baselines: [] });
  const baseline = await ok(dispatch('visualCreate', { capture }));
  assert.equal(baseline.status, 'pending');
  assert.equal(baseline.approvedBy, undefined);
  assert.equal(baseline.identity.browserVersion, browserVersion);
  assert.equal(baseline.imageRef.sha256, digest(png));
  assert.deepEqual(Object.keys(baseline.imageRef).sort(), ['evidenceToken', 'mediaType', 'sha256', 'sizeBytes']);
  assert.deepEqual(await dispatch('visualConfirm', { baselineId: baseline.baselineId, approvedBy: 'injected' }), fail('INVALID_INPUT'));
  const noCapture = async () => assert.fail('confirmation does not acquire capture');
  const pendingResult = await ok(dispatch('visualCompare', { baselineId: baseline.baselineId, capture }));
  assert.equal(pendingResult.status, 'unapproved');
  const approved = await ok(dispatch('visualConfirm', { baselineId: baseline.baselineId }, { actorKey, readCapture: noCapture }));
  assert.equal(approved.approvedBy, actorKey);
  assert.equal(approved.status, 'approved');
  assert.deepEqual(await dispatch('visualConfirm', { baselineId: baseline.baselineId }), fail('INVALID_STATE'));
  const { baselines } = await ok(reopen().dispatch({ op: 'visualHistory', projectId }, { actorKey }));
  assert.equal(baselines[0].approvedBy, actorKey);
  assert.equal(baselines[0].status, 'approved');
});

test('only uses Host-witnessed capture bytes and rejects unexpected selector fields', async t => {
  const { dispatch } = await setup(t);
  const noCapture = async () => assert.fail('invalid request must not acquire capture');
  for (const input of [
    {}, { capture: { ...capture, path: '/tmp/elsewhere.png' } }, { capture, png },
    { capture: { ...capture, stateHash: '../../private' } }, { capture: { ...capture, runId: '../other' } },
    { capture, projectId: '../outside' },
  ]) assert.deepEqual(await dispatch('visualCreate', input, { actorKey, readCapture: noCapture }), fail('INVALID_INPUT'));
  assert.deepEqual(await dispatch('visualCreate', { capture }, { readCapture: noCapture }), fail('FORBIDDEN'));
  assert.deepEqual(await dispatch('visualCreate', { capture }, { actorKey, readCapture: async () => null }), fail('NOT_READY'));
  assert.deepEqual(await dispatch('visualCreate', { capture }, { actorKey, readCapture: async () => ({ identity, png: '/tmp/elsewhere.png' }) }), fail('NOT_READY'));
  assert.deepEqual(await dispatch('visualCreate', { capture }, { actorKey, readCapture: async () => ({ identity: { ...identity, viewport: { ...viewport, dpr: 2 } }, png }) }), fail('NOT_READY'));
  assert.deepEqual(await dispatch('visualConfirm', { baselineId: randomUUID() }), fail('NOT_FOUND'));
  const { baselines } = await ok(dispatch('visualHistory'));
  assert.deepEqual(baselines, []);
});

test('serves only verified project- and actor-bound evidence handles, including visual diff', async t => {
  const { dispatch, dataRoot, reopen } = await setup(t);
  const { baselineId } = await ok(dispatch('visualCreate', { capture }));
  await ok(dispatch('visualConfirm', { baselineId }));
  const compare = await ok(dispatch('visualCompare', { baselineId, capture }, { actorKey, readCapture: async () => ({ identity, png: changed }) }));
  assert.equal(compare.status, 'different');
  assert.equal(compare.changedPixels, 1);
  assert.equal(compare.baselineImageRef.sha256, digest(png));
  assert.equal(compare.actualImageRef.sha256, digest(changed));
  assert.deepEqual(compare.bounds, { x: 0, y: 0, width: 1, height: 1 });
  const { evidenceToken } = compare.diffImageRef;
  const evidence = await ok(dispatch('visualEvidence', { evidenceToken }));
  assert.equal(evidence.mimeType, 'image/png');
  assert.equal(digest(Buffer.from(evidence.base64, 'base64')), compare.diffImageRef.sha256);
  assert.deepEqual(await dispatch('visualEvidence', { evidenceToken }, { actorKey: 'different-actor' }), fail('NOT_FOUND'));
  assert.deepEqual(await dispatch('visualEvidence', { evidenceToken, projectId: randomUUID() }), fail('NOT_FOUND'));
  assert.deepEqual(await dispatch('visualEvidence', { evidenceToken: '../../bad' }), fail('INVALID_INPUT'));
  const reopened = reopen();
  assert.deepEqual(await reopened.dispatch({ op: 'visualEvidence', projectId, evidenceToken }, { actorKey }), fail('NOT_FOUND'));
  const { baselines } = await ok(reopened.dispatch({ op: 'visualHistory', projectId }, { actorKey }));
  const freshPreview = await ok(reopened.dispatch({ op: 'visualEvidence', projectId, evidenceToken: baselines[0].imageRef.evidenceToken }, { actorKey }));
  assert.deepEqual(Buffer.from(freshPreview.base64, 'base64'), png);

  const [projectDirectory] = await readdir(dataRoot);
  const comparisonDirectory = join(dataRoot, projectDirectory, 'comparison-0001');
  const [runDir] = (await readdir(comparisonDirectory)).filter(name => name.startsWith('explorer-'));
  await writeFile(join(comparisonDirectory, runDir, 'page-0002-screenshot.png'), Buffer.alloc(evidence.sizeBytes));
  assert.deepEqual(await dispatch('visualEvidence', { evidenceToken }), fail('EVIDENCE_UNAVAILABLE'));
});

test('reports incompatible stable fixture state without publishing a diff', async t => {
  const { dispatch } = await setup(t);
  const { baselineId } = await ok(dispatch('visualCreate', { capture }));
  await ok(dispatch('visualConfirm', { baselineId }));
  const args = { baselineId, capture };
  const nestedState = { ...identity, stateId: 'catalog-expanded' };
  const result = await ok(dispatch('visualCompare', args, { actorKey, readCapture: async () => ({ png, identity: nestedState }) }));
  assert.equal(result.status, 'incompatible');
  assert.deepEqual(result.mismatches, ['stateId']);
  assert.equal(result.diffImageRef, undefined);
});
