const modelError = code => Object.assign(new Error(code), { code });
function validateRoute(value) {
  if (!value || typeof value.provider !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value.provider) ||
      typeof value.model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,191}$/.test(value.model) ||
      (value.reasoningEffort !== undefined && (typeof value.reasoningEffort !== 'string' || !/^[a-zA-Z0-9_-]{1,32}$/.test(value.reasoningEffort)))) return;
  return {provider:value.provider,model:value.model,...(value.reasoningEffort ? {reasoningEffort:value.reasoningEffort}:{})};
}
const usageKeys=['inputTokens','outputTokens','totalTokens','cacheReadTokens','cacheWriteTokens'];

/** One bounded completion with the configured DSH default; never runs model tools or logs provider payloads. */
export function createDshCompletion(ctx, { timeoutMs = 90_000, route } = {}) {
  const explicit = route === undefined ? undefined : validateRoute(route);
  return async ({ system, prompt, signal, maxOutputBytes, onReceipt }) => {
    signal?.throwIfAborted();
    const selection = route === undefined ? validateRoute(ctx.get('agentDefaultModel')?.currentSelection()) : explicit;
    const llm = ctx.get('llm');
    if (typeof llm?.stream !== 'function' || !selection?.provider || !selection.model) throw modelError('AI_UNAVAILABLE');
    const { provider, model, reasoningEffort } = selection;
    const controller = new AbortController();
    const deadline = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true }));
    const onAbort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(modelError('AI_TIMEOUT')), timeoutMs);
    const collect = async () => {
      controller.signal.throwIfAborted();
      const stream = await llm.stream({ provider, model, ...(reasoningEffort ? { reasoningEffort } : {}), system,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        signal: controller.signal, tools: [], maxTokens: 4096 });
      let output = '';
      const usage={};
      for await (const event of stream) {
        controller.signal.throwIfAborted();
        if (event.type === 'text-delta') {
          if (typeof event.text !== 'string') throw modelError('AI_STREAM_FAILED');
          output += event.text;
          if (Buffer.byteLength(output) > maxOutputBytes) {
            controller.abort(modelError('AI_OUTPUT_LIMIT'));
            controller.signal.throwIfAborted();
          }
        } else if (event.type === 'usage') {
          for(const key of usageKeys)if(Number.isSafeInteger(event.usage?.[key])&&event.usage[key]>=0)usage[key]=event.usage[key];
        } else if (event.type === 'finish') {
          if (event.reason?.kind !== 'stop' || !output.trim()) throw modelError('AI_STREAM_FAILED');
          onReceipt?.({provider,model,finish:'stop',usage});
          return output;
        } else if (event.type.startsWith('tool-') || event.type === 'error' ||
                   (event.type === 'block-start' && event.blockType === 'tool-call') ||
                   (event.type === 'block-end' && event.block?.type === 'tool-call')) {
          controller.abort(modelError('AI_STREAM_FAILED'));
          controller.signal.throwIfAborted();
        }
      }
      throw modelError('AI_STREAM_FAILED');
    };
    try {
      return await Promise.race([deadline, collect()]);
    } catch (error) {
      signal?.throwIfAborted();
      if (error === controller.signal.reason) throw error;
      throw modelError('AI_STREAM_FAILED');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };
}
