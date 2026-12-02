import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openLeaseStore } from '../src/browser/lease-store.js';

const storeModule = new URL('../src/browser/lease-store.js', import.meta.url).href;
const dbName = 'browser-leases.sqlite';
const unavailable = { code: 'LEASE_STORE_UNAVAILABLE' };
const inactive = { code: 'LEASE_INACTIVE' };
const invalidState = { code: 'LEASE_INVALID_STATE' };
const busy = { code: 'LEASE_BUSY' };
const unconfirmed = { code: 'CLEANUP_UNCONFIRMED' };
const owner = { pid: 802, startTime: '2026-11-30T07:00:00Z', details: { source: 'host' } };
const processes = [{ kind: 'worker', pid: 803, startedAt: '947058222' }, { kind: 'browser', pid: 804 }];

function fixture(t) {
  const parent = mkdtempSync(join(realpathSync(tmpdir()), 'dsh-lease-store-'));
  const root = join(parent, 'private');
  mkdirSync(root, { mode: 0o700 });
  t.after(() => { rmSync(parent, { recursive: true, force: true }); });
  const open = options => {
    const store = openLeaseStore(root, options);
    t.after(() => store.close());
    return store;
  };
  return { root, parent, file: join(root, dbName), open };
}

test('opens a provisioned private SQLite DB and persists phase and JSON metadata', t => {
  const { open, file } = fixture(t);
  assert.throws(() => open(), unavailable);
  const writer = open({ initialize: true });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(writer.current(), null);
  writer.reserve({ id: 'generation-1', owner });
  assert.deepEqual(writer.current(), { id: 'generation-1', owner, state: 'acquiring', processes: [] });
  writer.transition('generation-1', 'acquiring', processes);
  writer.transition('generation-1', 'active');
  writer.close();
  const reader = open({ initialize: true });
  assert.deepEqual(reader.current(), { id: 'generation-1', owner, state: 'active', processes });
  assert.throws(() => reader.release('generation-1'), invalidState);
  reader.transition('generation-1', 'closing');
  reader.release('generation-1');
  assert.equal(reader.current(), null);
});

test('reserve conflicts across handles, distinguishes quarantine, and never frees on handle close', t => {
  const { open } = fixture(t);
  const writer = open({ initialize: true });
  const contender = open();
  writer.reserve({ id: 'first', owner });
  assert.throws(() => contender.reserve({ id: 'second', owner }), busy);
  writer.transition('first', 'active');
  assert.throws(() => contender.reserve({ id: 'second', owner }), busy);
  writer.transition('first', 'closing', processes);
  assert.throws(() => contender.reserve({ id: 'second', owner }), busy);
  writer.transition('first', 'cleanup-unconfirmed');
  writer.close();
  assert.throws(() => contender.reserve({ id: 'second', owner }), unconfirmed);
  assert.throws(() => contender.transition('first', 'active'), invalidState);
  assert.deepEqual(contender.current(), { id: 'first', owner, state: 'cleanup-unconfirmed', processes });
  // The trusted caller supplies proof outside the store by deciding to call release.
  contender.release('first');
  contender.reserve({ id: 'second', owner });
  assert.equal(contender.current().id, 'second');
});

test('stale generations cannot mutate, release, or reappear after a newer reservation', t => {
  const { open } = fixture(t);
  const stale = open({ initialize: true });
  const next = open();
  stale.reserve({ id: 'old', owner: 'fixture-owner' });
  stale.release('old'); // attested rollback by caller
  assert.throws(() => stale.release('old'), inactive);
  next.reserve({ id: 'new', owner });
  assert.throws(() => stale.transition('old', 'closing', processes), inactive);
  assert.throws(() => stale.release('old'), inactive);
  assert.deepEqual(next.current(), { id: 'new', owner, state: 'acquiring', processes: [] });
  next.release('new');
  next.close();
  assert.throws(() => open().reserve({ id: 'old', owner }), inactive);
});

test('recovery cannot release or update a generation whose revision changed', t => {
  const { open } = fixture(t);
  const ownerStore = open({ initialize: true });
  const recoveryStore = open();
  ownerStore.reserve({ id: 'one', owner });
  assert.equal(ownerStore.current().revision, 1);
  ownerStore.transition('one', 'closing', undefined, { revision: 1 });
  const observed = recoveryStore.current();
  assert.equal(observed.revision, 2);
  ownerStore.transition('one', 'closing', processes);
  const mismatch = { code: 'LEASE_REVISION_MISMATCH' };
  assert.throws(() => recoveryStore.release('one', { revision: observed.revision }), mismatch);
  assert.throws(() => recoveryStore.transition('one', 'cleanup-unconfirmed', [], { revision: observed.revision }), mismatch);
  assert.equal(ownerStore.current().revision, 3);
  assert.deepEqual(ownerStore.current().processes, processes);
  recoveryStore.release('one', { revision: 3 });
  assert.equal(ownerStore.current(), null);
});

test('persists a revision-fenced cleanup witness only in the closing phase', t => {
  const { open } = fixture(t);
  const store = open({ initialize: true });
  store.reserve({ id: 'one', owner });
  assert.equal(store.current().cleanupVerified, false);
  assert.throws(() => store.confirmCleanup('one'), invalidState);
  store.transition('one', 'closing');
  assert.throws(() => store.confirmCleanup('one', { revision: 1 }), { code: 'LEASE_REVISION_MISMATCH' });
  store.confirmCleanup('one', { revision: 2 });
  store.close();
  const recovered = open();
  assert.equal(recovered.current().cleanupVerified, true);
  assert.equal(recovered.current().revision, 3);
  recovered.transition('one', 'closing', processes);
  assert.equal(recovered.current().cleanupVerified, false);
  recovered.confirmCleanup('one');
  recovered.transition('one', 'cleanup-unconfirmed');
  assert.equal(recovered.current().cleanupVerified, false);
  assert.throws(() => recovered.confirmCleanup('one'), invalidState);
  assert.throws(() => recovered.confirmCleanup('stale'), inactive);
});

test('competing closing witnesses cannot overwrite each other or release an unproved revision', t => {
  const { open } = fixture(t);
  const a = open({initialize:true}), b = open();
  a.reserve({id:'race',owner}); a.transition('race','closing',processes);
  const options = {revision:a.current().revision,owner,state:'closing',processes};
  a.confirmCleanup('race',options);
  assert.throws(()=>b.confirmCleanup('race',options),{code:'LEASE_REVISION_MISMATCH'});
  assert.throws(()=>b.confirmCleanup('race',{...options,revision:options.revision+1}),invalidState);
  b.transition('race','closing',[...processes,{pid:1001}]);
  assert.throws(()=>a.release('race',{...options,revision:options.revision+1,requireWitness:true}),{code:'LEASE_REVISION_MISMATCH'});
  const latest=b.current();
  assert.throws(()=>a.release('race',{revision:latest.revision,owner,state:'closing',requireWitness:true}),invalidState);
  assert.equal(a.current().cleanupVerified,false);
});

test('an interrupted SQLite witness update leaves the reservation and revision unchanged', t => {
  const { file, open } = fixture(t);
  const store=open({initialize:true});
  store.reserve({id:'interrupted',owner}); store.transition('interrupted','closing',processes);
  const before=store.current();
  const injector=new DatabaseSync(file);
  try {
    injector.exec('BEGIN IMMEDIATE');
    injector.prepare('UPDATE lease SET cleanup_verified = 1, revision = revision + 1 WHERE id = ?').run(before.id);
    injector.close(); // SQLite rolls back uncommitted transaction on disconnect.
  } finally { if (injector.isOpen) injector.close(); }
  const recovered=open().current();
  assert.equal(recovered.revision,before.revision);
  assert.equal(recovered.cleanupVerified,false);
  assert.throws(()=>store.reserve({id:'next',owner}),busy);
});

test('rejects out-of-order phases and malformed process metadata without changing the lease', t => {
  const { open } = fixture(t);
  const store = open({ initialize: true });
  store.reserve({ id: 'one', owner });
  for (const invalid of [null, {}, ['not an identity'], [null], [() => {}], [{ toJSON: () => [] }]]) {
    assert.throws(() => store.transition('one', 'acquiring', invalid), TypeError);
  }
  store.transition('one', 'acquiring', processes);
  store.transition('one', 'active');
  assert.throws(() => store.transition('one', 'acquiring'), invalidState);
  assert.deepEqual(store.current(), { id: 'one', owner, state: 'active', processes });
});

test('refuses relative, aliased, or non-private roots', t => {
  const { root, parent } = fixture(t);
  const alias = join(parent, 'alias');
  symlinkSync(root, alias);
  for (const invalid of ['.', `${root}/.`, `${root}/`, alias]) {
    assert.throws(() => openLeaseStore(invalid, { initialize: true }), unavailable);
  }
  chmodSync(root, 0o755);
  assert.throws(() => openLeaseStore(root, { initialize: true }), unavailable);
});

test('does not create a new DB when the provisioned file disappears even through a live handle', t => {
  const { open, file } = fixture(t);
  const store = open({ initialize: true });
  store.reserve({ id: 'old', owner });
  rmSync(file);
  assert.throws(() => store.current(), unavailable);
  assert.throws(() => store.release('old'), unavailable);
  assert.throws(() => open(), unavailable);
  assert.throws(() => open({ initialize: true }), unavailable);
});

test('rejects linked DB files and SQLite sidecars', t => {
  const { open, root, parent, file } = fixture(t);
  const store = open({ initialize: true });
  const outside = join(parent, 'outside');
  const journal = join(root, `${dbName}-journal`);
  writeFileSync(outside, '', { mode: 0o600 });
  symlinkSync(outside, journal);
  assert.throws(() => store.reserve({ id: 'one', owner }), unavailable);
  rmSync(journal);
  store.close();
  const linked = join(parent, 'db-hardlink');
  linkSync(file, linked);
  assert.throws(() => open(), unavailable);
  rmSync(file);
  symlinkSync(linked, file);
  assert.throws(() => open({ initialize: true }), unavailable);
});

test('refuses a corrupt DB without replacing it', t => {
  const { open, file } = fixture(t);
  open({ initialize: true }).close();
  writeFileSync(file, 'not SQLite');
  assert.throws(() => open(), unavailable);
  assert.throws(() => open({ initialize: true }), unavailable);
  assert.equal(statSync(file).size, 10);
});

test('refuses an unsupported schema version even under explicit initialization', t => {
  const { open, file } = fixture(t);
  open({ initialize: true }).close();
  const raw = new DatabaseSync(file);
  try { raw.exec('PRAGMA user_version = 999'); } finally { raw.close(); }
  assert.throws(() => open(), unavailable);
  assert.throws(() => open({ initialize: true }), unavailable);
});

test('a live handle fails closed after the schema changes', t => {
  const { open, file } = fixture(t);
  const store = open({ initialize: true });
  const raw = new DatabaseSync(file);
  try { raw.exec('ALTER TABLE lease ADD COLUMN unexpected TEXT'); } finally { raw.close(); }
  assert.throws(() => store.current(), unavailable);
  assert.throws(() => store.reserve({ id: 'new', owner }), unavailable);
});

test('current and reserve reject structurally malformed stored process data', t => {
  const { open, file } = fixture(t);
  const store = open({ initialize: true });
  store.reserve({ id: 'bad', owner });
  const raw = new DatabaseSync(file);
  try { raw.exec(`PRAGMA ignore_check_constraints = ON; UPDATE lease SET processes = '[null]'`); } finally { raw.close(); }
  assert.throws(() => store.current(), unavailable);
  assert.throws(() => store.reserve({ id: 'other', owner }), unavailable);
  assert.throws(() => store.release('bad'), unavailable);
});

test('two competing Node processes produce one winner and one LEASE_BUSY', { timeout: 10_000 }, async t => {
  const { open, root } = fixture(t);
  const store = open({ initialize: true });
  const script = `
    import { openLeaseStore } from ${JSON.stringify(storeModule)};
    const [root, id] = process.argv.slice(1);
    const store = openLeaseStore(root);
    process.once('message', () => {
      let result = 'reserved';
      try { store.reserve({ id, owner: { pid: process.pid } }); }
      catch (error) { result = error.code; }
      store.close();
      process.send(result, () => process.disconnect());
    });
    process.send('ready');
  `;
  const children = ['left', 'right'].map(id => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, root, id], {
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'], timeout: 8_000,
    });
    t.after(() => child.kill());
    return { child, id, ready: once(child, 'message'), done: once(child, 'exit') };
  });
  const readyMessages = await Promise.all(children.map(async ({ ready }) => (await ready)[0]));
  assert.deepEqual(readyMessages, ['ready', 'ready']);
  const outcomes = await Promise.all(children.map(async ({ child }) => {
    const result = once(child, 'message');
    child.send('reserve');
    return (await result)[0];
  }));
  assert.deepEqual([...outcomes].sort(), ['LEASE_BUSY', 'reserved']);
  assert.deepEqual(await Promise.all(children.map(({ done }) => done)), [[0, null], [0, null]]);
  const winner = children[outcomes.indexOf('reserved')];
  assert.deepEqual(store.current(), { id: winner.id, owner: { pid: winner.child.pid }, state: 'acquiring', processes: [] });
});
