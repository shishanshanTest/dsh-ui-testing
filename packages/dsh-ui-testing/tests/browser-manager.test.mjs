import assert from 'node:assert/strict';
import test from 'node:test';
import { BrowserManager } from '../src/browser/manager.js';

const opened = (overrides = {}) => ({ observe: async url => ({ url, title: 'Fixture' }), close: async () => ({ confirmed: true }), ...overrides });
function fixture(overrides, options) {
  return new BrowserManager({ async open() { return opened(overrides); } }, options);
}
const url = 'http://127.0.0.1:44000/';

test('exclusively reserves startup and closing until explicit close confirmation', async () => {
  const startup = Promise.withResolvers(), close = Promise.withResolvers();
  const manager = new BrowserManager({ open: () => startup.promise });
  const acquiring = manager.acquire();
  assert.equal(manager.status().state, 'acquiring');
  await assert.rejects(manager.acquire(), { code: 'LEASE_BUSY' });
  const lease = await (startup.resolve(opened({ close: () => close.promise })), acquiring);
  assert.equal(typeof lease.id, 'string');
  assert.deepEqual(await lease.observe(url), { url, title: 'Fixture' });
  const releasing = lease.release();
  assert.equal(lease.release(), releasing);
  assert.equal(manager.status().state, 'closing');
  await assert.rejects(manager.acquire(), { code: 'LEASE_BUSY' });
  close.resolve({ confirmed: true });
  await releasing;
  assert.deepEqual(manager.status(), { state: 'idle' });
  await assert.rejects(lease.observe(url), { code: 'LEASE_INACTIVE' });
});

test('does not free a lease if close returns nothing, fails or times out', async () => {
  for (const close of [async () => undefined, async () => { throw Error('exit unknown'); }, () => new Promise(() => {})]) {
    const manager = fixture({ close }, { closeTimeoutMs: 20 });
    const lease = await manager.acquire();
    await assert.rejects(lease.release(), { code: 'CLEANUP_UNCONFIRMED' });
    assert.deepEqual(manager.status(), { state: 'cleanup-unconfirmed', leaseId: lease.id });
    await assert.rejects(manager.acquire(), { code: 'CLEANUP_UNCONFIRMED' });
  }
});

test('a close acknowledgement arriving after the deadline cannot silently clear quarantine', async () => {
  const closing = Promise.withResolvers();
  const manager = fixture({ close: () => closing.promise }, { closeTimeoutMs: 5 });
  const lease = await manager.acquire();
  await assert.rejects(lease.release(), { code: 'CLEANUP_UNCONFIRMED' });
  closing.resolve({ confirmed: true });
  await new Promise(setImmediate);
  assert.equal(manager.status().state, 'cleanup-unconfirmed');
  await assert.rejects(manager.acquire(), { code: 'CLEANUP_UNCONFIRMED' });
});

test('startup failure may free only if the adapter attests rollback; otherwise holds reservation', async () => {
  for (const attested of [true, false]) {
    const cause = Object.assign(new Error('startup error'), { cleanupConfirmed: attested });
    const manager = new BrowserManager({ open: async () => { throw cause; } });
    await assert.rejects(manager.acquire(), attested ? cause : { code: 'CLEANUP_UNCONFIRMED', cause });
    assert.equal(manager.status().state, attested ? 'idle' : 'cleanup-unconfirmed');
  }
});

test('abort during acquisition fences off late success until owned cleanup completes', async () => {
  const startup = Promise.withResolvers(), closed = Promise.withResolvers(), called = Promise.withResolvers();
  const manager = new BrowserManager({ open: () => startup.promise });
  const abort = new AbortController();
  const acquiring = manager.acquire({ signal: abort.signal });
  abort.abort();
  await assert.rejects(acquiring, { name: 'AbortError' });
  await assert.rejects(manager.acquire(), { code: 'LEASE_BUSY' });
  startup.resolve(opened({ close: () => { called.resolve(); return closed.promise; } }));
  await called.promise;
  assert.equal(manager.status().state, 'closing');
  closed.resolve({ confirmed: true });
  await new Promise(setImmediate);
  assert.deepEqual(manager.status(), { state: 'idle' });
});

test('aborted input cannot reserve; active observations serialize and are fenced on release', async () => {
  const entered = Promise.withResolvers(), late = Promise.withResolvers();
  let observes = 0;
  const manager = fixture({ observe: async (_url, { signal }) => { observes++; entered.resolve(signal); return late.promise; } });
  await assert.rejects(manager.acquire({ signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.deepEqual(manager.status(), { state: 'idle' });
  const lease = await manager.acquire();
  const current = lease.observe(url);
  const signal = await entered.promise;
  await assert.rejects(lease.observe(url), { code: 'OBSERVATION_BUSY' });
  await lease.release();
  assert.equal(signal.aborted, true);
  late.resolve({ url });
  await assert.rejects(current, { name: 'AbortError' });
  assert.equal(observes, 1);
});

test('release is idempotent even when resource abort synchronously reenters release', async () => {
  let closes = 0, reentered, lease;
  const entered = Promise.withResolvers();
  const manager = fixture({
    observe(_url, { signal }) {
      signal.addEventListener('abort', () => { reentered = lease.release(); }, { once: true });
      entered.resolve();
      return new Promise(() => {});
    },
    async close() { closes++; return { confirmed: true }; },
  });
  lease = await manager.acquire();
  const observed = assert.rejects(lease.observe(url), { name: 'AbortError' });
  await entered.promise;
  const released = lease.release();
  await Promise.all([released, observed, reentered]);
  assert.equal(closes, 1);
});

test('a lease lifetime abort closes its resource and rejects further observations', async () => {
  const closing = Promise.withResolvers();
  const manager = fixture({ close: () => closing.promise });
  const controller = new AbortController();
  const lease = await manager.acquire({ signal: controller.signal });
  controller.abort();
  assert.equal(manager.status().state, 'closing');
  await assert.rejects(lease.observe(url), { code: 'LEASE_INACTIVE' });
  closing.resolve({ confirmed: true });
  await lease.release();
  assert.equal(manager.status().state, 'idle');
});

test('a malformed opened resource is closed if possible, otherwise quarantined', async () => {
  let closes = 0;
  const recoverable = fixture({ observe: undefined, async close() { closes++; return { confirmed: true }; } });
  await assert.rejects(recoverable.acquire(), /no observation capability/);
  assert.equal(closes, 1);
  assert.equal(recoverable.status().state, 'idle');
  const unsafe = fixture({ close: undefined });
  await assert.rejects(unsafe.acquire(), { code: 'CLEANUP_UNCONFIRMED' });
  assert.equal(unsafe.status().state, 'cleanup-unconfirmed');
});

test('aborting only an observation does not admit overlap while adapter is still pending', async () => {
  const started = Promise.withResolvers(), late = Promise.withResolvers();
  const manager = fixture({ observe: () => { started.resolve(); return late.promise; } });
  const lease = await manager.acquire();
  const controller = new AbortController();
  const first = lease.observe(url, { signal: controller.signal });
  await started.promise;
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  await assert.rejects(lease.observe(url), { code: 'OBSERVATION_BUSY' });
  late.resolve({ url });
  await new Promise(setImmediate);
  assert.deepEqual(await lease.observe(url), { url });
  await lease.release();
});
