import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const install = join(process.resourcesPath ?? '/', 'app.asar/dsh/node_modules/@deepseek-ai/dsh/package.json');
const key = 'synthetic-bootstrap-key-not-a-secret';
const provider = 'anthropic';
const model = 'claude-sonnet-4-5';

// A missing/bypassed official adapter, ambient key fallback, wrong endpoint,
// or metrics retaining request data must break this test.
test('isolated bootstrap uses the shipped adapter and records only metadata', { skip: !process.versions.electron }, async () => {
  const entry = new URL('../scripts/v1-provider-bootstrap.mjs', import.meta.url);
  const setup = await import(entry).catch(error => {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && error.url === entry.href) return {};
    throw error;
  });
  assert.equal(typeof setup.setupV1Provider, 'function', 'Provider bootstrap must export setupV1Provider');
  const require = createRequire(install);
  const { Context } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')));
  const { createDshCompletion } = await import('../src/host/dsh-model.js');
  const { designWithAI } = await import('../src/ai/design.js');
  const host = new Context();
  let ambientCredentialReads = 0;
  host.provide('credentials', { resolve() { ambientCredentialReads++; throw new Error('Unexpected ambient credential lookup'); } });
  const ambientFetch = globalThis.fetch;
  const calls = [];
  const answer=JSON.stringify({schemaVersion:1,analyst:{notes:[]},designer:{testCases:[{
    title:'Check the heading',preconditions:[],steps:['Open the entry page'],expectedResult:'Heading says Library',sourceRefs:['R1'],
  }]},reviewer:{questions:[]}});
  const entries = [
    ['message_start', { message: {type:'message', id:'msg_fixture', model, role:'assistant', content:[], stop_reason:null, usage:{input_tokens:11,output_tokens:0}} }],
    ['content_block_start', { index:0, content_block:{type:'text',text:''} }],
    ['content_block_delta', { index:0, delta:{type:'text_delta',text:answer} }],
    ['content_block_stop', { index:0 }],
    ['message_delta', { delta:{stop_reason:'end_turn',stop_sequence:null}, usage:{output_tokens:3} }],
    ['message_stop', {}],
  ];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const { origin, pathname } = new URL(request.url);
    calls.push({ url: origin + pathname, method: request.method, explicitKey: request.headers.get('x-api-key') === key });
    return new Response(entries.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({type,...data})}\n\n`).join(''),
      { headers: { 'content-type': 'text/event-stream' } });
  };
  try {
    await assert.rejects(setup.setupV1Provider(host,{ install, provider:'arbitrary-gateway',model,apiKey:key }),
      { code:'V1_PROVIDER_INVALID' });
    const receipt = await setup.setupV1Provider(host, { install, provider, model, apiKey:key });
    assert.deepEqual(calls, [], 'bootstrap itself must not request the provider');
    assert.deepEqual(host.get('agentDefaultModel').currentSelection(), {provider, model});
    const result=await designWithAI({mode:'requirement',requirementsText:'REQ-1: / contains "Library"',complete:createDshCompletion(host)});
    assert.deepEqual(calls, [{ url:'https://api.anthropic.com/v1/messages', method:'POST', explicitKey:true }]);
    assert.equal(result.observationStatus,'unobserved');
    assert.equal(result.coverage.verified,0);
    assert.equal(result.ai.status,'generated');
    assert.equal(result.ai.testCases[0].confirmation,'pending');
    const stats = receipt.snapshot();
    assert.equal(stats.totalCalls, 1);
    assert.equal(stats.textDeltas, 1);
    assert.equal(stats.finish.stop, 1);
    assert.equal(stats.usage.outputTokens, 3);
    assert.equal(ambientCredentialReads, 0);
    assert.doesNotMatch(JSON.stringify(stats), /synthetic|credentials|x-api-key/);
  } finally {
    globalThis.fetch = ambientFetch;
    await host.fiber.dispose();
  }
});

// Exercise endpoint and key wiring for the other allowlisted route too; its
// provider failure must be counted without retaining the provider error body.
test('official OpenAI route keeps failure details out of its receipt', { skip: !process.versions.electron }, async () => {
  const { setupV1Provider } = await import('../scripts/v1-provider-bootstrap.mjs');
  const require = createRequire(install);
  const { Context } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')));
  const host = new Context();
  const ambientFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push({ origin:new URL(request.url).origin,
      explicitKey:request.headers.get('authorization') === `Bearer ${key}` });
    return Response.json({error:{code:'invalid_api_key', message:`not stored: ${key}`}}, {status:401});
  };
  try {
    const selection = {provider:'openai',model:'gpt-4.1-mini'};
    const receipt = await setupV1Provider(host, {install,...selection,apiKey:key});
    const events = await Array.fromAsync(host.get('llm').stream({...selection,
      messages:[{role:'user', content:[{type:'text',text:'synthetic prompt'}]}],maxTokens:64}));
    assert.deepEqual(requests, [{origin:'https://api.openai.com',explicitKey:true}]);
    assert.equal(events.at(-1).reason.kind, 'error');
    assert.equal(receipt.snapshot().finish.error, 1);
    assert.doesNotMatch(JSON.stringify(receipt.snapshot()), /invalid_api_key|not stored|synthetic/);
  } finally {
    globalThis.fetch = ambientFetch;
    await host.fiber.dispose();
  }
});
