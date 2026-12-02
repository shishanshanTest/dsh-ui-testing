import { createRequire } from 'node:module';
import { isAbsolute, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const routes = new Map([
  ['anthropic', 'https://api.anthropic.com'],
  ['openai', 'https://api.openai.com/v1'],
]);
const keyRef = 'DSH_UI_TESTING_V1_PROVIDER_KEY';
const version = '0.2.2-rc.5';
const modelName = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const safeError = code => Object.assign(new Error(code), { code });

/**
 * Configure an already isolated Host using an explicit test key. `install` is
 * the absolute installed @deepseek-ai/dsh/package.json. This does not call a
 * provider; the caller later dispatches a synthetic run and owns Host disposal.
 */
export async function setupV1Provider(host, { install, provider, model, apiKey } = {}) {
  const endpoint = routes.get(provider);
  if (!endpoint || typeof model !== 'string' || !modelName.test(model) ||
      typeof apiKey !== 'string' || !/^[!-~]{1,1024}$/.test(apiKey) ||
      typeof install !== 'string' || !isAbsolute(install) ||
      !install.endsWith(sep + join('@deepseek-ai', 'dsh', 'package.json'))) {
    throw safeError('V1_PROVIDER_INVALID');
  }

  const rollback = [];
  const stats = {
    totalCalls: 0, textDeltas: 0,
    finish: { stop: 0, 'tool-calls': 0, 'max-tokens': 0, aborted: 0, error: 0, other: 0 },
    usage: { inputTokens: 0, outputTokens: 0 },
  };
  try {
    if (!host || host.get('agentDefaultModel') || host.get('settings') ||
        host.get('configEditor') || host.get('inspector')) throw new Error();
    const require = createRequire(install);
    const cli = require(install);
    if (cli.name !== '@deepseek-ai/dsh' || cli.version !== version) throw new Error();
    const load = async name => {
      const id = `@deepseek-ai/${name}`;
      if (require(`${id}/package.json`).version !== version) throw new Error();
      return import(pathToFileURL(require.resolve(id)));
    };
    const [{ LlmRuntime }, adapter, { AgentDefaultModelConfig }, { createLaunchEnvironmentSnapshot }] = await Promise.all([
      load('dsh-llm'), load('dsh-llm-pi-ai'), load('dsh-agent-default-model'), load('dsh-launch-environment'),
    ]);
    const mount = async (scope, plugin, config) => {
      const fiber = scope.plugin(plugin, config);
      rollback.push(() => fiber.dispose());
      await fiber;
    };
    if (!host.get('llm')) await mount(host, LlmRuntime);
    const llm = host.get('llm');
    if (!(llm instanceof LlmRuntime) || llm.listProviders().length) throw new Error();

    // Hide inherited credential stores and disable native sign-in/settings.
    // The adapter gets an allowlisted, in-memory launch snapshot, never process.env.
    const scope = host.isolate('credentials').isolate('launchEnvironment').isolate('authorization').isolate('settings');
    const snapshot = createLaunchEnvironmentSnapshot([{ source: 'process', values: { [keyRef]: apiKey } }]);
    rollback.push(scope.provide('launchEnvironment', snapshot));
    await mount(scope, { inject: adapter.inject, apply: adapter.apply, Config: adapter.Config }, {
      providers: { [provider]: { apiKeyEnv: keyRef, baseURL: endpoint, models: [{ id: model }] } },
    });
    if (!llm.listProviders().some(route => route.id === provider)) throw new Error();
    await mount(host, AgentDefaultModelConfig, { provider, model });
    if (host.get('agentDefaultModel')?.currentSelection().model !== model) throw new Error();

    rollback.push(host.on('llm/stream', async function* (options, next) {
      if (options.provider !== provider || options.model !== model) { yield* next(); return; }
      stats.totalCalls++;
      for await (const chunk of next()) {
        if (chunk.type === 'text-delta') stats.textDeltas++;
        else if (chunk.type === 'finish') {
          const kind = chunk.reason.kind;
          stats.finish[Object.hasOwn(stats.finish, kind) ? kind : 'other']++;
        } else if (chunk.type === 'usage') {
          for (const key of ['inputTokens', 'outputTokens']) {
            if (Number.isSafeInteger(chunk.usage[key]) && chunk.usage[key] >= 0) stats.usage[key] += chunk.usage[key];
          }
        }
        yield chunk;
      }
    }));
    return Object.freeze({ provider, model, snapshot: () => structuredClone(stats) });
  } catch {
    for (const dispose of rollback.reverse()) {
      try { await dispose(); } catch { /* No dependency diagnostics cross the harness boundary. */ }
    }
    throw safeError('V1_PROVIDER_SETUP_FAILED');
  }
}
