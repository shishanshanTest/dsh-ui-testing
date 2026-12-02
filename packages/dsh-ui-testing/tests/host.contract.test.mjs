import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const install = process.env.DSH_M1A_INSTALL;
assert.ok(install, 'run through the installed Electron in RunAsNode mode');
const desktop = JSON.parse(fs.readFileSync(path.resolve(install, '../../../../package.json')));
assert.equal(desktop.dshBuildCommit, '3f85d888b1297107937d9bd5b853f7e733e179a4');
const runtime = createRequire(path.join(install, 'package.json'));
const url = name => pathToFileURL(runtime.resolve(name)).href;
const rootUrl = new URL('../', import.meta.url);
const { Context } = await import(url('@deepseek-ai/cordis'));
const { TypertRegistry } = await import(url('@deepseek-ai/dsh-typert-registry'));
const { TypertGatewayService } = await import(url('@deepseek-ai/dsh-api-gateway'));
const { HostConnectionService, Peer } = await import(url('@deepseek-ai/dsh-client-connection'));
const typertLoader = await import(url('@deepseek-ai/dsh-typert-loader'));
const clientGateway = await import(url('@deepseek-ai/dsh-api-gateway/client'));
const packageRoot = fileURLToPath(rootUrl);
const packageName = 'dsh-ui-testing';
const expected = { ok: true, value: { schemaVersion: 1, blocked: true } };
const denied = { ok: false, code: 'FORBIDDEN' };
const query = { schemaVersion: 1 };

async function setup(t, { config = true, profile = true, formalAlias = false } = {}) {
  const temporary = fs.mkdtempSync(path.join(packageRoot, '.m1a-contract-'));
  const home = fs.realpathSync(temporary);
  assert.equal(path.dirname(home), fs.realpathSync(packageRoot));
  const dir = path.join(home, 'profiles', 'desktop');
  fs.mkdirSync(dir, { recursive: true });
  const host = new Context();
  t.after(async () => { try { await host.fiber.dispose(); } finally { fs.rmSync(home, { recursive: true }); } });
  host.provide('profileContext', { name: 'desktop', home, dir: profile ? dir : home, installAnchor:path.join(install,'package.json') });
  host.provide('remoteAccess', { decide: () => ({ kind: 'allow' }) });
  await host.plugin(TypertRegistry);
  await host.plugin(ctx => { new HostConnectionService(ctx, [], {}); }); // no webServer, no credentials, no listening socket
  await host.plugin(TypertGatewayService, {});
  const { default: plugin } = await import('dsh-ui-testing');
  let fiber;
  if (formalAlias) {
    const fakeUserHome = path.join(home, 'fake-user');
    fs.mkdirSync(fakeUserHome);
    fs.symlinkSync(home, path.join(fakeUserHome, '.dsh'), 'dir');
    const original = process.env.HOME;
    process.env.HOME = fakeUserHome;
    try { fiber = host.plugin(plugin, { isolatedTestHome: home }); await fiber; }
    finally { if (original === undefined) delete process.env.HOME; else process.env.HOME = original; }
  } else {
    fiber = host.plugin(plugin, config ? { isolatedTestHome: home } : {});
    await fiber;
  }
  assert.ok(host.get('uiTesting'));
  const loaderRow = { options: { name: packageName }, fiber, disabled: false };
  host.provide('loader', { entries: () => [loaderRow] }); // simulate initial composition row only
  const loader = host.plugin({ inject: typertLoader.inject, apply: ctx => typertLoader.apply(ctx.extend({ baseUrl: new URL('../package.json', import.meta.url).href }), { packages: [] }) });
  await loader;
  assert.ok(host.typert.local.get('uiTesting/overview'));
  const invoke = (peer, args = { query }, method = 'overview', signal) => host.typertGateway.invoke({ namespace: 'uiTesting', method, args, peer, signal });
  return { host, loader, fiber, invoke, browser: host.connection.browserPeer };
}

test('installed Loader and Gateway register and call only the read-only overview', async t => {
  const s = await setup(t);
  assert.deepEqual(await s.invoke(s.browser), expected);
  await assert.rejects(s.invoke(s.browser, {}, 'startFixture'), /uiTesting\/startFixture/);
  await assert.rejects(s.invoke(s.browser, {}, 'cancel'), /uiTesting\/cancel/);
  assert.deepEqual(s.host.get('uiTesting').overview(query), denied, 'no invocation context');
});

test('only the exact admitted browser owner in the configured test profile can read', async t => {
  const s = await setup(t);
  const apiOwner = new Peer(s.host, { principal: { kind: 'owner' } });
  const other = new Peer(s.host, { principal: { kind: 'guest' } });
  assert.deepEqual(await s.invoke(apiOwner), denied);
  assert.deepEqual(await s.invoke(other), denied);
  const disabled = await setup(t, { config: false });
  assert.deepEqual(await disabled.invoke(disabled.browser), denied);
  const wrong = await setup(t, { profile: false });
  assert.deepEqual(await wrong.invoke(wrong.browser), denied);
  await apiOwner.dispose();
  await assert.rejects(s.invoke(apiOwner), /peer|Peer/);
});

test('a canonical path that aliases the standard home fails closed', async t => {
  const s = await setup(t, { formalAlias: true });
  assert.deepEqual(await s.invoke(s.browser), denied);
});

test('malformed input, body-supplied principal, and cancellation are rejected', async t => {
  const s = await setup(t);
  for (const args of [{}, { query: { schemaVersion: 2 } }, { query: { schemaVersion: 1, principal: 'owner' } }, { query, principal: 'owner' }]) {
    await assert.rejects(s.invoke(s.browser, args), /argument|query|field/i);
  }
  const cancelled = new AbortController();
  cancelled.abort();
  await assert.rejects(s.invoke(s.browser, { query }, 'overview', cancelled.signal), /abort|cancel/i);
});

test('withdrawal removes descriptor and Host service; an old call cannot read', async t => {
  const s = await setup(t);
  await s.fiber.dispose();
  assert.equal(s.host.get('uiTesting'), undefined);
  await assert.rejects(s.invoke(s.browser), { code: 'gateway/service-unavailable' });
  await s.loader.dispose();
  assert.equal(s.host.typert.local.get('uiTesting/overview'), undefined);
  await assert.rejects(s.invoke(s.browser), { code: 'gateway/definition-unavailable' });
});

test('installed Client Gateway mounts contribution and invokes installed Host Gateway over fake unary carrier', async t => {
  const s = await setup(t);
  const client = new Context();
  t.after(() => client.fiber.dispose());
  await client.plugin(TypertRegistry);
  client.provide('connection', {
    interactions: 'none',
    rpc: {
      open() { throw new Error('streams not allowed'); },
      async call(channel, endpoint, payload, signal) {
        assert.equal(channel, '/api');
        assert.equal(endpoint, 'uiTesting/overview');
        return { ok: true, value: await s.invoke(s.browser, payload.args, 'overview', signal) };
      },
    },
  });
  await client.plugin(clientGateway);
  const registrations = new Map();
  client.provide('locale', { register: () => () => {}, bind: () => key => key });
  client.provide('slots', {
    inject: (_key, callback) => callback(),
    register: (options, component) => {
      registrations.set(options.name, component);
      return () => registrations.delete(options.name);
    },
  });
  let lazy;
  const source = fs.readFileSync(new URL(import.meta.resolve('dsh-ui-testing/client')), 'utf8');
  runInNewContext(source, { AbortController, window: { __ModuleLoader__: { load: value => { lazy = value; } } } });
  assert.equal(lazy.id, 'dsh-ui-testing');
  const plugin = lazy.factory(() => ({ createElement() {} }));
  const fiber = client.plugin(plugin);
  await fiber;
  assert.deepEqual([...registrations.keys()], ['main', 'sidebar.panellist']);
  const ns = client.get('remote.uiTesting');
  assert.deepEqual(structuredClone(await ns.overview(query)), { ok: true, value: expected });
  await fiber.dispose();
  assert.equal(registrations.size, 0);
  assert.equal(client.get('remote.uiTesting'), undefined);
  await assert.rejects(async () => ns.overview(query));
});

test('real Cordis dispose during Client mount does not register late slots or throw', async t => {
  const client = new Context();
  t.after(() => client.fiber.dispose());
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  let mounts = 0;
  client.provide('remote.uiTesting', {});
  client.provide('remote', { async $mount() {
    entered.resolve();
    await finish.promise;
    mounts++;
    return async () => { mounts--; };
  } });
  client.provide('locale', { register() { assert.fail('late locale registration'); } });
  client.provide('slots', { inject() { assert.fail('late slot registration'); } });
  let lazy;
  runInNewContext(fs.readFileSync(new URL(import.meta.resolve('dsh-ui-testing/client')), 'utf8'), { window: { __ModuleLoader__: { load: value => { lazy = value; } } } });
  const fiber = client.plugin(lazy.factory(() => ({ createElement() {} })));
  const activation = Promise.resolve(fiber);
  await entered.promise;
  const removal = fiber.dispose();
  finish.resolve();
  await Promise.all([activation, removal]);
  assert.equal(mounts, 0);
});


