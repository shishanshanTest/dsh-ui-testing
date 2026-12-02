import { randomUUID } from 'node:crypto';
import { createVisualStore } from '../visual/index.js';

const MAX_EVIDENCE_TOKENS = 256;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const id = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const hash = /^[a-f0-9]{64}$/;
const fields = new Map([
  ['visualHistory', []], ['visualCreate', ['capture']], ['visualConfirm', ['baselineId']],
  ['visualCompare', ['baselineId', 'capture']], ['visualEvidence', ['evidenceToken']],
]);
const ok = value => ({ ok: true, value });
const fail = code => ({ ok: false, code });
const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);

function hasKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Reflect.ownKeys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validRequest(request) {
  const operation = fields.get(request?.op);
  return operation && hasKeys(request, ['op', 'projectId', ...operation]) && matches(request.projectId, id) &&
    (!operation.includes('baselineId') || matches(request.baselineId, uuid)) &&
    (!operation.includes('evidenceToken') || matches(request.evidenceToken, uuid)) &&
    (!operation.includes('capture') || (hasKeys(request.capture, ['runId', 'stateHash']) &&
      matches(request.capture.runId, uuid) && matches(request.capture.stateHash, hash)));
}

function validActor(actorKey) {
  return typeof actorKey === 'string' && actorKey.length > 0 && actorKey.length <= 128 &&
    actorKey === actorKey.trim() && !/[\p{Cc}\p{Cf}]/u.test(actorKey);
}

/**
 * Host-only bridge. The workflow must authorize the exact browser actor and
 * verify project ownership on every call, including visualEvidence. readCapture
 * is a Host closure over the authorized selector, not a method from the request.
 */
export function createVisualWorkbench({ dataRoot, browserVersion }) {
  // Ephemeral references, not bearer authorization. Restart or eviction requires
  // a fresh authorized history/comparison call to obtain another handle.
  const evidenceTokens = new Map();
  function exposeRef(ref, actorKey) {
    const evidenceToken = randomUUID();
    if (evidenceTokens.size >= MAX_EVIDENCE_TOKENS) evidenceTokens.delete(evidenceTokens.keys().next().value);
    evidenceTokens.set(evidenceToken, { actorKey, ref });
    const { mediaType, sha256, sizeBytes } = ref;
    return { evidenceToken, mediaType, sha256, sizeBytes };
  }

  function exposeBaseline({ imageRef, ...baseline }, actorKey) {
    return { ...baseline, imageRef: exposeRef(imageRef, actorKey) };
  }

  function exposeComparison({ baselineImageRef, actualImageRef, diffImageRef, ...comparison }, actorKey) {
    return {
      ...comparison,
      ...(baselineImageRef && { baselineImageRef: exposeRef(baselineImageRef, actorKey) }),
      ...(actualImageRef && { actualImageRef: exposeRef(actualImageRef, actorKey) }),
      ...(diffImageRef && { diffImageRef: exposeRef(diffImageRef, actorKey) }),
    };
  }

  const open = projectId => createVisualStore({ root: dataRoot, projectId });

  async function readPreview({ projectId, evidenceToken }, actorKey) {
    const target = evidenceTokens.get(evidenceToken);
    if (!target || target.actorKey !== actorKey || target.ref.projectId !== projectId) return fail('NOT_FOUND');
    const { ref } = target;
    try {
      const store = await open(projectId);
      const png = await store.readEvidence(ref);
      return ok({ mimeType: ref.mediaType, sha256: ref.sha256, sizeBytes: ref.sizeBytes, base64: png.toString('base64') });
    } catch {
      return fail('EVIDENCE_UNAVAILABLE');
    }
  }

  async function dispatch(request, { actorKey, readCapture } = {}) {
    if (!validActor(actorKey)) return fail('FORBIDDEN');
    if (!validRequest(request)) return fail('INVALID_INPUT');
    const { op, projectId, baselineId } = request;
    if (op === 'visualEvidence') return readPreview(request, actorKey);
    try {
      let capture;
      if (op === 'visualCreate' || op === 'visualCompare') {
        if (typeof readCapture !== 'function') return fail('NOT_READY');
        const witnessed = await readCapture();
        const { width, height, dpr } = witnessed?.identity?.viewport ?? {};
        if (!Buffer.isBuffer(witnessed?.png) || width !== 1024 || height !== 768 || dpr !== 1) return fail('NOT_READY');
        capture = {
          png: witnessed.png,
          identity: { ...witnessed.identity, browserVersion: witnessed.identity.browserVersion ?? browserVersion },
        };
      }
      const store = await open(projectId);
      switch (op) {
      case 'visualHistory':
        return ok({ baselines: (await store.history()).map(record => exposeBaseline(record, actorKey)) });
      case 'visualCreate':
        return ok(exposeBaseline(await store.createBaseline(capture), actorKey));
      case 'visualConfirm':
        return ok(exposeBaseline(await store.confirmBaseline({ baselineId, approvedBy: actorKey }), actorKey));
      case 'visualCompare':
        return ok(exposeComparison(await store.compare({ baselineId, ...capture }), actorKey));
      }
    } catch (error) {
      if (error?.message === 'Visual baseline not found in project') return fail('NOT_FOUND');
      if (error?.message === 'Visual baseline is already approved' ||
          error?.message === 'Visual baseline budget exceeded' || error?.message === 'Visual comparison budget exceeded') return fail('INVALID_STATE');
      return fail('WORKFLOW_UNAVAILABLE');
    }
  }
  return { dispatch };
}
