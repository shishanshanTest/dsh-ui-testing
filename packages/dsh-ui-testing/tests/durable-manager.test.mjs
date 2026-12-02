import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openLeaseStore } from '../src/browser/lease-store.js';
import { createDurableBrowserManager } from '../src/browser/durable-manager.js';

const identity = (pid, ppid, pgid = pid) => ({ pid, ppid, pgid, uid: 501, startedAt: `${pid}.000001`, executable: '/fixture/node' });
const owner = identity(100, 1);
const runner = identity(200, 100);
const browser = identity(300, 200);
const child = identity(301, 300, 300);
const url = 'http://127.0.0.1:30000/';

async function fixture(t, options = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'ui-durable-')));
  const store = openLeaseStore(root, { initialize: true });
  t.after(async () => { store.close(); await rm(root, { recursive: true }); });
  const alive = new Map([[owner.pid, owner], [runner.pid, runner], [browser.pid, browser], [child.pid, child]]);
  const done = new AbortController();
  const calls = [];
  const supervisor = {
    async identify(pid) { return alive.get(pid) ?? null; },
    async verify(id) { const x = alive.get(id.pid); return !x ? 'gone' : x.startedAt === id.startedAt && x.executable === id.executable ? 'same' : 'mismatch'; },
    async verifyGroup(id) { return [...alive.values()].some(x => x.pgid === id.pgid) ? 'occupied' : 'empty'; },
    async snapshotTree(id) { return id.pid === runner.pid ? [browser, child].filter(x => alive.has(x.pid)) : [child].filter(x => alive.has(x.pid)); },
  };
  const cleaner = async () => { calls.push('close'); for (const id of [runner, browser, child]) alive.delete(id.pid); return { confirmed:true }; };
  const launcher = { async open({ supervise }) {
    assert.equal(store.current().state, 'acquiring', 'intent commits before process admission');
    await supervise({ role:'runner', pid:runner.pid, executable:runner.executable });
    await supervise({ role:'browser', pid:browser.pid, executable:browser.executable });
    return { observe: async input => { calls.push('observe'); return {url: input}; }, close: options.close ?? cleaner,
      exited: done.signal, verifyOwnedArtifactsGone: options.verifyArtifacts ?? (async () => options.artifactsGone !== false) };
  } };
  const manager = await createDurableBrowserManager({ store, supervisor, launcher, ownerPid:owner.pid, closeTimeoutMs:options.closeTimeoutMs ?? 100 });
  return { store, supervisor, launcher, manager, alive, calls, done, root };
}

test('durable manager records owned runner and browser and releases only once', async t => {
  const f = await fixture(t);
  const lease = await f.manager.acquire();
  assert.equal(f.store.current().state, 'active');
  assert.deepEqual(f.store.current().processes.filter(x => x.role !== 'descendant').map(x => x.identity.pid), [200,300]);
  assert.deepEqual(await lease.observe(url), {url});
  await Promise.all([lease.release(),lease.release()]);
  assert.deepEqual(f.calls,['observe','close']);
  assert.equal(f.store.current(),null);
});

test('timeout and unknown artifacts keep persistent quarantine despite late exit', async t => {
  const gate = Promise.withResolvers();
  const f = await fixture(t,{ close: () => gate.promise, closeTimeoutMs:15 });
  const lease = await f.manager.acquire();
  await assert.rejects(lease.release(),{code:'CLEANUP_UNCONFIRMED'});
  assert.equal(f.store.current().state,'cleanup-unconfirmed');
  gate.resolve({confirmed:true});
  await new Promise(setImmediate);
  await assert.rejects(f.manager.acquire(),{code:'CLEANUP_UNCONFIRMED'});
  assert.equal(f.store.current().state,'cleanup-unconfirmed');
  const second = await fixture(t,{artifactsGone:false});
  await assert.rejects((await second.manager.acquire()).release(),{code:'CLEANUP_UNCONFIRMED'});
  assert.equal(second.store.current().state,'cleanup-unconfirmed');
});

test('a browser or runner exit fences further observations and does not trust close alone', async t => {
  for(const crashed of [browser,runner]) {
    const f = await fixture(t,{close:async()=>({confirmed:true})});
    const lease = await f.manager.acquire();
    f.alive.delete(crashed.pid);
    f.done.abort();
    await assert.rejects(lease.observe(url));
    await assert.rejects(lease.release(),{code:'CLEANUP_UNCONFIRMED'});
    assert.equal(f.store.current().state,'cleanup-unconfirmed');
  }
});

test('same PID with a different start time never grants close ownership or a release', async t => {
  const f = await fixture(t);
  const lease = await f.manager.acquire();
  f.alive.set(browser.pid,{...browser,startedAt:'1000.000000'});
  await assert.rejects(lease.release(),{code:'CLEANUP_UNCONFIRMED'});
  assert.deepEqual(f.calls,[]);
  assert.equal(f.store.current().state,'cleanup-unconfirmed');
});

test('reconcile refuses a live owner and quarantines orphan, mismatch and unknown launch window', async t => {
  const f = await fixture(t);
  const lease = await f.manager.acquire();
  assert.equal((await f.manager.reconcile()).state,'held');
  f.alive.delete(owner.pid);
  assert.equal((await f.manager.reconcile()).state,'cleanup-unconfirmed');
  assert.deepEqual(f.calls,[]);
  assert.equal(f.store.current().id,lease.id);
  f.alive.set(runner.pid,{...runner,executable:'/different/binary'});
  assert.equal((await f.manager.reconcile()).state,'cleanup-unconfirmed');
  const gap = await fixture(t);
  gap.store.reserve({id:'deferred-launch',owner});
  gap.alive.delete(owner.pid);
  assert.equal((await gap.manager.reconcile()).state,'cleanup-unconfirmed');
  assert.equal(gap.store.current().id,'deferred-launch');
});

test('restart does not infer complete cleanup from absent recorded PIDs alone', async t => {
  const f = await fixture(t);
  await f.manager.acquire();
  f.alive.clear();
  assert.equal((await f.manager.reconcile()).state,'cleanup-unconfirmed');
  assert.equal(f.store.current().state,'cleanup-unconfirmed');
  assert.deepEqual(f.calls,[]);
});

test('restart recovers only a durable cleanup witness, never signaling from records', async t => {
  const f = await fixture(t);
  const lease = await f.manager.acquire();
  f.store.transition(lease.id,'closing');
  f.store.confirmCleanup(lease.id,{revision:f.store.current().revision});
  f.alive.clear();
  const reopened = openLeaseStore(f.root);
  t.after(()=>reopened.close());
  const replacement = identity(800,1);
  f.alive.set(replacement.pid,replacement);
  const restarted = await createDurableBrowserManager({store:reopened,supervisor:f.supervisor,launcher:f.launcher,ownerPid:replacement.pid});
  assert.deepEqual(await restarted.reconcile(),{state:'reconciled',leaseId:lease.id});
  assert.equal(reopened.current(),null);
  assert.deepEqual(f.calls,[]);
});

test('late pre-close observation cannot dispatch shutdown after lease timeout', async t => {
  const f = await fixture(t,{closeTimeoutMs:15});
  const lease = await f.manager.acquire();
  const raw = f.supervisor.snapshotTree;
  const blocked = Promise.withResolvers();
  f.supervisor.snapshotTree = async (...args) => { await blocked.promise; return raw(...args); };
  await assert.rejects(lease.release(),{code:'CLEANUP_UNCONFIRMED'});
  blocked.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(f.calls,[]);
  assert.equal(f.store.current().state,'cleanup-unconfirmed');
});

test('timeout before shutdown dispatch cancels a delayed group check', async t => {
  const f = await fixture(t,{ closeTimeoutMs:15 });
  const lease = await f.manager.acquire();
  const raw = f.supervisor.verify;
  let calls = 0;
  const gate = Promise.withResolvers();
  f.supervisor.verify = async id => { if (++calls === 4) await gate.promise; return raw(id); };
  await assert.rejects(lease.release(),{code:'CLEANUP_UNCONFIRMED'});
  gate.resolve();
  await new Promise(setImmediate);
  assert.deepEqual(f.calls,[]);
});

test('a later cleanup revision is not attested by an in-flight proof', async t => {
  const entered = Promise.withResolvers(), resume = Promise.withResolvers();
  const f = await fixture(t,{verifyArtifacts:async()=>{entered.resolve(); await resume.promise; return true;}});
  const other = openLeaseStore(f.root); t.after(()=>other.close());
  const lease = await f.manager.acquire();
  const close = lease.release();
  assert.equal(lease.release(),close);
  await entered.promise;
  const snapshot = other.current();
  other.transition(lease.id,'closing',[...snapshot.processes,{role:'descendant',identity:identity(555,300)}],{revision:snapshot.revision});
  resume.resolve();
  await assert.rejects(close,{code:'CLEANUP_UNCONFIRMED'});
  assert.equal(other.current().cleanupVerified,false);
  assert.equal(other.current().processes.at(-1).identity.pid,555);
  assert.throws(()=>other.reserve({id:'other',owner}),{code:'CLEANUP_UNCONFIRMED'});
});

test('owner changes at the same revision cannot inherit an in-flight proof', async t => {
  const entered=Promise.withResolvers(),resume=Promise.withResolvers();
  const f=await fixture(t,{verifyArtifacts:async()=>{entered.resolve(); await resume.promise; return true;}});
  const lease=await f.manager.acquire();
  const closing=lease.release(); await entered.promise;
  const db=new DatabaseSync(join(f.root,'browser-leases.sqlite'));
  db.prepare('UPDATE lease SET owner = ? WHERE id = ?').run(JSON.stringify(identity(987,1)),lease.id); db.close();
  resume.resolve();
  await assert.rejects(closing,{code:'CLEANUP_UNCONFIRMED'});
  assert.equal(f.store.current().owner.pid,987);
  assert.equal(f.store.current().cleanupVerified,false);
  assert.notEqual(f.store.current(),null);
});

test('database refusal before spawn prevents any launcher call', async t => {
  const f = await fixture(t);
  const manager = await createDurableBrowserManager({store:{reserve(){throw Error('disk I/O');},current:()=>null}, supervisor:f.supervisor, launcher:{open(){assert.fail('must not launch');}},ownerPid:owner.pid});
  await assert.rejects(manager.acquire(),/disk I\/O/);
});
