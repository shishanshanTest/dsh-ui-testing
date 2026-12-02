import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createPlaywrightAdapter } from '../src/browser/playwright-adapter.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLeaseStore } from '../src/browser/lease-store.js';
import { createOwnedRunnerLauncher } from '../src/browser/owned-runner.js';

const worker = new URL('./fixtures/lease-runner.mjs', import.meta.url);
function launchFixture(t, fault = '', onFork, options = {}) {
  let child; let end;
  const launcher = createOwnedRunnerLauncher({ spawnRunner() {
    child = fork(worker, [fault], { detached:true, stdio:['ignore','ignore','ignore','ipc'], env:{ LANG:'C' },execArgv:[] });
    onFork?.(child);
    end = once(child,'exit');
    return child;
  }, expectedRunnerExecutable:process.execPath, expectedBrowserExecutable:'/fixture/chromium', handshakeTimeoutMs:1500, ...options });
  t.after(async()=>{ if (child?.connected) child.disconnect(); await end; });
  return { launcher, child:()=>child, end:()=>end };
}

test('only admitted owned IPC runner starts work, protocol close is idempotent',async t=>{
  const f=launchFixture(t);const calls=[];
  const r=await f.launcher.open({ supervise: async item => { calls.push(item.role); if(item.role==='runner') assert.equal(item.pid,f.child().pid); } });
  assert.deepEqual(calls,['runner','browser']);
  assert.deepEqual(await r.observe('fixture',{}),{url:'fixture'});
  const closing=r.close();assert.equal(r.close(),closing);
  assert.deepEqual(await closing,{confirmed:true});
  assert.equal(await r.verifyOwnedArtifactsGone(),true);
  assert.equal((await f.end())[0],0);
});

test('runner cannot nominate a different executable as the owned browser',async t=>{
  const f=launchFixture(t,'unexpected-executable');
  const roles=[];
  await assert.rejects(f.launcher.open({supervise:async item=>roles.push(item.role)}), /executable/);
  assert.deepEqual(roles,['runner']);
  assert.equal((await f.end())[0],0);
});

test('owned runner forwards unexpected browser exit separately from runner exit',async t=>{
  const f=launchFixture(t,'browser-exit');
  const r=await f.launcher.open({supervise:async()=>{}});
  if(!r.exited.aborted) await Promise.race([once(r.exited,'abort'), new Promise((_,reject)=>setTimeout(()=>reject(Error('no browser exit notification')),150).unref())]);
  assert.equal(f.child().exitCode,null);
  assert.equal(await r.verifyOwnedArtifactsGone(),false);
  assert.deepEqual(await r.close(),{confirmed:true});
});

test('runner crash does not produce cleanup confirmation',async t=>{
  const f=launchFixture(t,'crash');
  const r=await f.launcher.open({supervise:async()=>{}});
  await assert.rejects(r.observe('fixture',{}));
  assert.equal(r.exited.aborted,true);
  await assert.rejects(r.close());
  assert.equal(await r.verifyOwnedArtifactsGone(),false);
});

test('actual Host process exit closes IPC, drains the synthetic runner, and leaves the startup intent', {timeout:8000}, async t=>{
  const root = await realpath(await mkdtemp(join(tmpdir(),'ui-host-loss-')));
  t.after(()=>rm(root,{recursive:true}));
  const drainMarker = join(root,'runner-drained');
  const hostPath = new URL('./fixtures/lease-host-loss.mjs',import.meta.url);
  const host = fork(hostPath,[root,drainMarker],{stdio:['ignore','ignore','ignore','ipc'], execArgv:[]});
  const hostExit = once(host,'exit');
  assert.deepEqual(await hostExit,[9,null]);
  for(let i=0;i<50;i++) {
    try { if(await readFile(drainMarker,'utf8')==='drained') break; } catch(error) { if(error.code!=='ENOENT') throw error; }
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  assert.equal(await readFile(drainMarker,'utf8'),'drained');
  assert.equal(await readFile(`${drainMarker}.settled`,'utf8'),'cancelled');
  const store=openLeaseStore(root);
  try { assert.equal(store.current().state,'acquiring'); assert.throws(()=>store.reserve({id:'next',owner:{}}),{code:'LEASE_BUSY'}); }
  finally {store.close();}
});

test('parent IPC loss stops the owned synthetic runner without signaling its PID',async t=>{
  const f=launchFixture(t);
  const r=await f.launcher.open({supervise:async()=>{}});
  f.child().disconnect();
  assert.equal((await f.end())[0],0);
  assert.equal(r.exited.aborted,true);
  await assert.rejects(r.close());
});

function fixtureEvents(t, fault, options) {
  const events = [];
  const first = Promise.withResolvers();
  const fixture = launchFixture(t, fault, child => child.on('message', message => {
    if (message?.fixtureEvent) {
      events.push(message.fixtureEvent);
      first.resolve(message.fixtureEvent);
    }
  }), options);
  return { ...fixture, events, first: first.promise };
}

test('caller abort reaches the running remote hook and drain waits for it before cleanup', { timeout:3000 }, async t => {
  const f = fixtureEvents(t, 'cooperate');
  const r = await f.launcher.open({ supervise:async()=>{} });
  const caller = new AbortController();
  const observed = r.observe('fixture', { signal:caller.signal });
  assert.equal(await f.first, 'observe-start');
  const reason = new Error('cancelled by caller');
  caller.abort(reason);
  await assert.rejects(observed, error => error === reason);
  assert.equal(r.state, 'cancelling');
  await assert.rejects(r.observe('never-replay'), /stopping/);
  // On the ordered IPC channel, the cancel sent before close must be the one
  // that aborted the remote operation. A local-only rejection cannot pass.
  assert.deepEqual(await r.close(), {confirmed:true});
  assert.equal(r.state, 'closed');
  assert.deepEqual(f.events, ['observe-start','observe-cancel','observe-end','context-close','browser-close','artifacts-gone']);
});

test('explicit close without caller abort cancels the operation and refuses new work immediately', { timeout:3000 }, async t => {
  const f = fixtureEvents(t, 'cooperate');
  const r = await f.launcher.open({ supervise:async()=>{} });
  const observation = assert.rejects(r.observe('fixture'), /stopping/);
  assert.equal(await f.first, 'observe-start');
  const closing = r.close();
  assert.equal(r.state, 'draining');
  await assert.rejects(r.observe('never-replay'), /stopping/);
  await observation;
  await closing;
  assert.deepEqual(f.events, ['observe-start','observe-stop','observe-end','context-close','browser-close','artifacts-gone']);
});

test('a noncooperative observation times out without overlapping remote cleanup', { timeout:3000 }, async t => {
  const f = fixtureEvents(t, 'ignore-abort');
  const r = await f.launcher.open({ supervise:async()=>{} });
  const observation = assert.rejects(r.observe('fixture'));
  assert.equal(await f.first, 'observe-start');
  await assert.rejects(r.close());
  await observation;
  assert.equal(r.state, 'cleanup-unconfirmed');
  assert.equal(await r.verifyOwnedArtifactsGone(), false);
  assert.equal((await f.end())[0], 1);
  assert.deepEqual(f.events, ['observe-start']);
});

test('close acknowledgement without child exit before the deadline is not confirmation', { timeout:3000 }, async t => {
  const f = fixtureEvents(t, 'late-exit', { closeTimeoutMs:150 });
  const r = await f.launcher.open({ supervise:async()=>{} });
  await assert.rejects(r.close(), /timed out/);
  assert.equal(await r.verifyOwnedArtifactsGone(), false);
  assert.equal((await f.end())[0], 0);
  assert.equal(r.state, 'cleanup-unconfirmed');
  assert.equal(await r.verifyOwnedArtifactsGone(), false);
});

test('handshake timeout also bounds process admission and signals its pending callback', { timeout:3000 }, async t => {
  const f = launchFixture(t, '', undefined, { handshakeTimeoutMs:50 });
  let admissionSignal;
  const watchdog = AbortSignal.timeout(250);
  const finish = Promise.withResolvers();
  watchdog.addEventListener('abort', () => finish.resolve(), {once:true});
  await assert.rejects(f.launcher.open({ supervise:async ({ signal }) => { admissionSignal = signal; await finish.promise; } }), /handshake timed out/);
  assert.equal(admissionSignal?.aborted, true);
  assert.equal((await f.end())[0], 0);
});

test('handshake timeout requests bounded remote rollback with the open signal', { timeout:3000 }, async t => {
  const f = fixtureEvents(t, 'open-hang', { handshakeTimeoutMs:100 });
  await assert.rejects(f.launcher.open({ supervise:async()=>{} }), /handshake timed out/);
  assert.deepEqual(f.events.slice(0, 1), ['open-start']);
  assert.equal((await f.end())[0], 0);
});

function mockFixtureChromium({ launch, connect, serverClose, exitSignal, calls }) {
  const child = { pid:301, exitCode:null };
  const server = { process:()=>child, wsEndpoint:()=> 'mock', async close() {
    calls.push('server-close');
    if (serverClose) await serverClose;
    if (exitSignal) child.signalCode = exitSignal;
    else child.exitCode = 0;
  } };
  const context = { async route() {}, async routeWebSocket() {}, async newPage() {}, async close() { calls.push('context-close'); } };
  const browser = { async newContext() { return context; }, async close() { calls.push('browser-close'); } };
  return {
    async launchServer() { if (launch) await launch; return server; },
    async connect() { calls.push('connect'); if (connect) await connect; return browser; },
  };
}
const fixturePages = new Map([['http://127.0.0.1:3000/', '<main>Fixture</main>']]);

test('a force-killed Chromium exit cannot certify cleanup', async () => {
  const session = await createPlaywrightAdapter({ chromium:mockFixtureChromium({exitSignal:'SIGKILL', calls:[]}), fixturePages }).open();
  await assert.rejects(session.close(), /exit was not confirmed/);
  assert.equal(session.state, 'cleanup-unconfirmed');
});

test('cancelled adapter startup joins an in-flight connect before browser and server cleanup', { timeout:3000 }, async () => {
  const connected = Promise.withResolvers();
  const calls = [];
  const adapter = createPlaywrightAdapter({ chromium:mockFixtureChromium({connect:connected.promise, calls}), fixturePages });
  const abort = new AbortController();
  const opening = assert.rejects(adapter.open({signal:abort.signal}), {cleanupConfirmed:true});
  await delay(0);
  assert.deepEqual(calls, ['connect']);
  abort.abort();
  await delay(0);
  assert.deepEqual(calls, ['connect']);
  connected.resolve();
  await opening;
  assert.deepEqual(calls, ['connect','browser-close','server-close']);
});

test('timed-out adapter close cannot be upgraded by late exit and is never retried', { timeout:3000 }, async () => {
  const closed = Promise.withResolvers();
  const calls = [];
  const adapter = createPlaywrightAdapter({ chromium:mockFixtureChromium({serverClose:closed.promise, calls}), fixturePages, closeTimeoutMs:40 });
  const session = await adapter.open();
  const timer = setTimeout(closed.resolve, 200);
  try {
    const closing = session.close();
    await assert.rejects(closing, /timed out/);
    closed.resolve();
    await delay(0);
    assert.equal(session.state, 'cleanup-unconfirmed');
    assert.equal(session.close(), closing);
    assert.deepEqual(calls, ['connect','context-close','browser-close','server-close']);
  } finally { clearTimeout(timer); }
});
