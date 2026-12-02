import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { realpath } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

const supported = { skip: process.platform !== 'darwin', timeout: 15_000 };
const ready = `process.title = 'synthetic browser'; process.on('disconnect', () => process.exit(0)); process.send(process.pid);`;

async function supervisor(options) {
  const module = await import('../src/browser/process-supervisor.js').catch(error => {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url?.endsWith('/browser/process-supervisor.js')) {
      assert.fail('process supervisor is not implemented');
    }
    throw error;
  });
  return module.createProcessSupervisor(options);
}

async function ownedNode(t, source = ready) {
  const child = spawn(process.execPath, ['--eval', source], {
    detached: true,
    stdio: ['ignore', 'ignore', 'inherit', 'pipe', 'ipc'],
  });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.stdio[3].end();
    if (child.connected) child.disconnect();
    // An owned ChildProcess handle is only used as a test cleanup backstop.
    const completed = await Promise.race([exited.then(() => true), delay(1_000, false, { ref: false })]);
    if (!completed) child.kill();
    await exited;
  });
  const [message] = await once(child, 'message', { signal: AbortSignal.timeout(4_000) });
  return { child, exited, message };
}

test('identifies an owned process by kernel start time and executable rather than its title', supported, async t => {
  const inspect = await supervisor();
  const { child } = await ownedNode(t);
  const identity = await inspect.identify(child.pid);
  assert.deepEqual(identity, {
    pid: child.pid, startedAt: identity.startedAt, executable: await realpath(process.execPath),
    uid: process.geteuid(), ppid: process.pid, pgid: child.pid,
  });
  assert.match(identity.startedAt, /^\d+\.\d{6}$/);
  assert.ok(Math.abs(Number(identity.startedAt) - Date.now() / 1_000) < 10);
});

test('verifies durable identity fields independently of reparenting', supported, async t => {
  const inspect = await supervisor();
  const { child } = await ownedNode(t);
  const identity = await inspect.identify(child.pid);
  assert.equal(await inspect.verify(JSON.parse(JSON.stringify(identity))), 'same');
  assert.equal(await inspect.verify({ ...identity, ppid: identity.ppid + 1 }), 'same');
  for (const change of [
    { startedAt: '1.000001' }, { executable: '/not/node' }, { uid: identity.uid + 1 },
    { pgid: identity.pgid + 1 },
  ]) {
    assert.equal(await inspect.verify({ ...identity, ...change }), 'mismatch', Object.keys(change)[0]);
  }
});

test('reports confirmed absence separately from invalid or unsupported queries', async t => {
  const inspect = await supervisor();
  for (const value of [0, -1, 1.5, 2147483648, '123', Infinity]) {
    await assert.rejects(inspect.identify(value), TypeError);
  }
  await assert.rejects(inspect.verify({ pid: process.pid }), TypeError);
  if (process.platform !== 'darwin') {
    await assert.rejects(inspect.identify(process.pid), { code: 'PROCESS_SUPERVISION_UNSUPPORTED' });
    return;
  }
  const { child, exited } = await ownedNode(t);
  const identity = await inspect.identify(child.pid);
  child.disconnect();
  await exited;
  assert.equal(await inspect.identify(child.pid), null);
  assert.equal(await inspect.verify(identity), 'gone');
});

test('a zombie still in the kernel process table is unknown, not absent', supported, async t => {
  const inspect = await supervisor();
  const source = `
    const { spawn } = require('node:child_process');
    const leaf = spawn(process.execPath, ['--eval', "process.on('message', () => process.exit(0)); process.send(process.pid);"], {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    leaf.once('message', pid => process.send(pid));
    process.once('message', () => {
      leaf.send('exit');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2_000);
    });
    process.on('disconnect', () => process.exit(0));
  `;
  const { child, message: leafPid } = await ownedNode(t, source);
  const leaf = await inspect.identify(leafPid);
  child.send('block-reaping');
  for (let i = 0; i < 10; i++) {
    let state;
    try { state = await inspect.verify(leaf); } catch (error) {
      assert.equal(error.code, 'PROCESS_SUPERVISION_UNKNOWN');
      return;
    }
    assert.equal(state, 'same', 'the parent has not reaped the child');
    await delay(30);
  }
  assert.fail('libproc continued to report a readable identity after the child exited');
});

const treeRoot = `
  const { spawn } = require('node:child_process');
  const leaf = spawn(process.execPath, ['--eval', 'process.stdin.resume(); process.send(process.pid);'], {
    detached: true, stdio: [3, 'ignore', 'inherit', 'ipc'],
  });
  leaf.once('message', leafPid => process.send(leafPid));
  process.on('disconnect', () => process.exit(0));
`;

test('snapshots same-owner descendants by parent links even outside the root group', supported, async t => {
  const inspect = await supervisor();
  const { child, message: leafPid } = await ownedNode(t, treeRoot);
  const root = await inspect.identify(child.pid);
  assert.deepEqual(await inspect.snapshotTree(root), [await inspect.identify(leafPid)]);
  const [leaf] = await inspect.snapshotTree(root);
  assert.equal(leaf.pid, leafPid);
  assert.equal(leaf.ppid, child.pid);
  assert.equal(leaf.pgid, leafPid);
  await assert.rejects(inspect.snapshotTree({ ...root, startedAt: '1.000001' }), { code: 'PROCESS_SUPERVISION_UNKNOWN' });
  await assert.rejects(inspect.snapshotTree({ ...root, uid: root.uid + 1 }), { code: 'PROCESS_SUPERVISION_UNKNOWN' });
  await assert.rejects((await supervisor({ maxTreeSize: 1 })).snapshotTree(root), { code: 'PROCESS_SUPERVISION_UNKNOWN' });
});

const sameGroupRoot = treeRoot.replace('detached: true, stdio:', 'stdio:');

test('a gone group leader does not imply empty group; observe its orphan without signaling', supported, async t => {
  const inspect = await supervisor();
  const { child, exited, message: leafPid } = await ownedNode(t, sameGroupRoot);
  const root = await inspect.identify(child.pid);
  const leaf = await inspect.identify(leafPid);
  assert.equal(leaf.pgid, root.pid);
  assert.deepEqual(await inspect.snapshotTree(root), [leaf]);
  assert.equal(await inspect.verifyGroup(root), 'occupied');
  await assert.rejects(inspect.verifyGroup(leaf), { code: 'PROCESS_SUPERVISION_UNKNOWN' });
  await assert.rejects(inspect.verifyGroup({ ...root, uid: root.uid + 1 }), { code: 'PROCESS_SUPERVISION_UNKNOWN' });
  child.disconnect();
  await exited;
  assert.equal(await inspect.verify(root), 'gone');
  await assert.rejects(inspect.snapshotTree(root), { code: 'PROCESS_SUPERVISION_UNKNOWN' });
  assert.equal(await inspect.verifyGroup(root), 'occupied');
  assert.equal(await inspect.verify(leaf), 'same', 'an orphan retains its durable identity');
  assert.notEqual((await inspect.identify(leafPid)).ppid, child.pid);
  child.stdio[3].end();
  for (let i = 0; i < 30; i++) {
    if (await inspect.verifyGroup(root) === 'empty') return;
    await delay(30);
  }
  assert.fail('the owned group did not empty after closing the leaf’s inherited pipe');
});
