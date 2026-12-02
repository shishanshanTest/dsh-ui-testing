import assert from 'node:assert/strict';
import { test } from 'node:test';

const input = { system: 'Only JSON', prompt: '{"requirements":[]}', maxOutputBytes: 64 };
const stop = { type: 'finish', reason: { kind: 'stop' } };
const text = value => ({ type: 'text-delta', index: 0, text: value });
async function adapter(stream, selection = { provider: 'configured', model: 'default' }, timeoutMs) {
  const { createDshCompletion } = await import('../src/host/dsh-model.js');
  return createDshCompletion({ get: name => ({ llm: { stream }, agentDefaultModel: { currentSelection: () => selection } })[name] }, { timeoutMs });
}

test('one tool-free DSH completion uses the trusted selection and only final text', async () => {
  const calls = [];
  const complete = await adapter(async function* (request) {
    calls.push(request);
    yield { type: 'reasoning-delta', delta: 'not user output' };
    yield text('{'); yield text('}'); yield stop;
  });
  assert.equal(await complete(input), '{}');
  assert.equal(calls.length, 1);
  const [{ provider, model, system, messages, tools, signal, maxTokens }] = calls;
  assert.deepEqual({ provider, model, system, messages, tools }, { provider: 'configured', model: 'default', system: 'Only JSON',
    messages: [{ role: 'user', content: [{ type: 'text', text: '{"requirements":[]}' }] }], tools: [] });
  assert.ok(signal instanceof AbortSignal && maxTokens > 0 && maxTokens <= 4096);
});

test('an explicit plugin route wins without changing the Host default and emits a bounded safe receipt', async () => {
  const { createDshCompletion } = await import('../src/host/dsh-model.js');
  const route={provider:'magpie-anthropic',model:'ai-lingxi/gpt-6.2-sol'};
  let receipt;
  const complete=createDshCompletion({get: key=>key==='llm'?{async *stream(options){
    assert.equal(options.provider,route.provider);assert.equal(options.model,route.model);assert.deepEqual(options.tools,[]);
    yield text('{}');yield {type:'usage',usage:{inputTokens:25,outputTokens:2,totalTokens:27,unsafe:'not persisted'}};yield stop;
  }}:key==='agentDefaultModel'?{currentSelection:()=>({provider:'different',model:'default'})}:undefined},{route});
  assert.equal(await complete({...input,onReceipt:value=>{receipt=value;}}),'{}');
  assert.deepEqual(receipt,{provider:route.provider,model:route.model,finish:'stop',usage:{inputTokens:25,outputTokens:2,totalTokens:27}});
});

test('an invalid explicit route cannot fall back silently', async () => {
  const { createDshCompletion }=await import('../src/host/dsh-model.js');
  const complete=createDshCompletion({get:key=>key==='llm'?{stream:()=>assert.fail('invalid route should not call a provider')}:
    {currentSelection:()=>({provider:'different',model:'default'})}},{route:{provider:'invalid route',model:'default'}});
  await assert.rejects(complete(input),{code:'AI_UNAVAILABLE'});
});

test('missing route performs zero requests', async () => {
  const complete = await adapter(() => assert.fail('must not initiate a provider call'), null);
  await assert.rejects(complete(input), { code: 'AI_UNAVAILABLE' });
});

test('truncated, failed, or tool-bearing responses are not accepted or retried', async () => {
  for (const end of [undefined, { type: 'finish', reason: { kind: 'length' } }, { type: 'tool-call', name: 'shell' }]) {
    let calls = 0;
    const complete = await adapter(async function* () {
      calls++; yield text('{}');
      if (end) yield end;
    });
    await assert.rejects(complete(input), { code: 'AI_STREAM_FAILED' });
    assert.equal(calls, 1);
  }
});

test('oversize Unicode output aborts the stream before acceptance', async () => {
  let requestSignal;
  const complete = await adapter(async function* ({ signal }) { requestSignal = signal; yield text('中文'); yield stop; });
  await assert.rejects(complete({ ...input, maxOutputBytes: 5 }), { code: 'AI_OUTPUT_LIMIT' });
  assert.equal(requestSignal.aborted, true);
});

test('an uncooperative provider cannot hold the workflow indefinitely', async () => {
  let requestSignal;
  const complete = await adapter(async function* ({ signal }) { requestSignal = signal; await new Promise(() => {}); }, undefined, 25);
  await assert.rejects(complete(input), { code: 'AI_TIMEOUT' });
  assert.equal(requestSignal.aborted, true);
});

test('caller cancellation is propagated exactly and aborts the provider', async () => {
  const controller = new AbortController();
  let requestSignal;
  const complete = await adapter(async function* ({ signal }) {
    requestSignal = signal;
    controller.abort();
    await new Promise(() => {});
  });
  await assert.rejects(complete({ ...input, signal: controller.signal }), reason => reason === controller.signal.reason);
  assert.equal(requestSignal.aborted, true);
});
