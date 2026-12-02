import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { types } from 'node:util';

const MAX_STEPS = 20;
const MAX_ASSERTIONS = 8;
const MAX_URL_LENGTH = 4096;
const programs = new WeakSet();

function designError(message) {
  return Object.assign(new TypeError(message), { code: 'AUTOMATION_DESIGN', category: 'design' });
}

function record(value, required, optional = []) {
  if (!value || typeof value !== 'object' || types.isProxy(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return false;
  const keys = Reflect.ownKeys(value);
  return required.every(key => Object.hasOwn(value, key)) && keys.every(key =>
    (required.includes(key) || optional.includes(key)) && Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'));
}

function list(values, max, name) {
  if (types.isProxy(values) || !Array.isArray(values) || values.length < 1 || values.length > max ||
      Reflect.ownKeys(values).length !== values.length + 1) throw designError(`Invalid ${name}`);
  return Array.from({ length: values.length }, (_, index) => {
    const item = Object.getOwnPropertyDescriptor(values, index);
    if (!item || !Object.hasOwn(item, 'value')) throw designError(`Invalid ${name}`);
    return item.value;
  });
}

function literal(value, max) {
  return typeof value === 'string' && value.length <= max && value.isWellFormed() && Boolean(value.trim()) &&
    !/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value);
}

function permittedPaths(allowedUrls) {
  const paths = new Map();
  let origin;
  for (const value of list(allowedUrls, 100, 'automation allowedUrls')) {
    const url = typeof value === 'string' && value.length <= MAX_URL_LENGTH &&
      !/[?#\\\s\u0000-\u001f\u007f]|%(?![\da-f]{2})/iu.test(value) && URL.parse(value);
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.href !== value || url.username || url.password) {
      throw designError('Automation allowedUrls must contain exact HTTP(S) loopback URLs without credentials, queries or fragments');
    }
    const { hostname } = url;
    if (hostname !== 'localhost' && hostname !== '[::1]' && !(isIP(hostname) === 4 && hostname.startsWith('127.'))) {
      throw designError('Automation allowedUrls must be loopback URLs');
    }
    origin ??= url.origin;
    if (origin !== url.origin) throw designError('Automation allowedUrls must share one origin');
    paths.set(url.pathname, value);
  }
  return paths;
}

/** Compile a case already approved at the trusted Host boundary. No I/O or execution. */
export function compileAutomationCase(input, { allowedUrls } = {}) {
  if (!record(input, ['id', 'version', 'status', 'expectedBasis', 'steps']) || input.status !== 'approved' ||
      typeof input.id !== 'string' || !/^[a-z\d][a-z\d_-]{0,79}$/iu.test(input.id) ||
      !Number.isSafeInteger(input.version) || input.version < 1) {
    throw designError('Automation requires an explicitly approved, versioned case');
  }
  const { id, version, expectedBasis } = input;
  if (!record(expectedBasis, ['type', 'reference']) || !['human-review', 'provided-requirement'].includes(expectedBasis.type) ||
      !literal(expectedBasis.reference, 128)) throw designError('Automation requires confirmed expectation provenance');
  const paths = permittedPaths(allowedUrls);
  const steps = list(input.steps, MAX_STEPS, 'automation steps').map((step, index) => {
    if (!record(step, ['pathname', 'assertions'], ['action']) || !paths.has(step.pathname)) {
      throw designError(`Step ${index + 1} needs an exact authorized pathname`);
    }
    let action;
    if (Object.hasOwn(step, 'action')) {
      const target = step.action;
      if (!record(target, ['kind', 'label']) || !['expand-menu', 'open-popover'].includes(target.kind) ||
          !literal(target.label, 240) || target.label.replace(/\s+/gu, ' ').trim() !== target.label) {
        throw designError(`Step ${index + 1} needs a supported native action and exact label`);
      }
      action = Object.freeze({ kind: target.kind, label: target.label });
    }
    const assertions = list(step.assertions, MAX_ASSERTIONS, 'step assertions').map(assertion => {
      if (!record(assertion, ['phase', 'field', 'operator', 'text']) ||
          (assertion.phase !== 'before' && !(action && assertion.phase === 'after')) ||
          !['title', 'dom'].includes(assertion.field) || !['equals', 'contains', 'not-contains'].includes(assertion.operator) ||
          !literal(assertion.text, 512)) throw designError(`Step ${index + 1} has an invalid assertion`);
      return Object.freeze({ phase: assertion.phase, field: assertion.field, operator: assertion.operator, text: assertion.text });
    });
    return Object.freeze({ pathname: step.pathname, url: paths.get(step.pathname), ...(action && { action }),
      assertions: Object.freeze(assertions) });
  });
  const program = Object.freeze({ id, version, expectedBasis: Object.freeze({ type: expectedBasis.type, reference: expectedBasis.reference }),
    steps: Object.freeze(steps) });
  programs.add(program);
  return program;
}

function observationPhases(observed, { url, action }) {
  const valid = item => item?.url === url && typeof item.title === 'string' && item.title.length <= 4096 &&
    typeof item.dom === 'string' && item.dom.length <= 2 * 1024 * 1024;
  if (!valid(observed)) return;
  const actions = Object.hasOwn(observed, 'actions') ? observed.actions : [];
  if (!Array.isArray(actions)) return;
  if (!actions.length) return Object.hasOwn(observed, 'before') ? undefined : [['before', observed]];
  if (actions.length !== 1 || !action || actions[0]?.kind !== action.kind || actions[0]?.label !== action.label ||
      !valid(observed.before) || Object.hasOwn(observed.before, 'before') || Object.hasOwn(observed.before, 'actions')) return;
  return [['before', observed.before], ['after', observed]];
}

const failed = (category, reason) => ({ status: 'failed', category, reason });
const passed = { status: 'passed', category: null, reason: null };

function checkAssertion(assertion, value, evidenceRef) {
  const { operator, text } = assertion;
  const matches = operator === 'equals' ? value === text : value.includes(text) === (operator === 'contains');
  Object.assign(assertion, { status: matches ? 'passed' : 'failed', evidenceRef });
}

/**
 * Execute only an in-memory compiler output. Every step observes a fresh page and
 * at most one exact native action. Before checks describe the captured before
 * state; they do not gate the already-approved adapter action. No case-supplied
 * code, selectors, or network requests are executed by this module.
 */
export async function executeAutomation({ manager, evidence, program, signal }) {
  if (!programs.has(program)) throw designError('A compiled automation case is required');
  if (typeof manager?.acquire !== 'function' || typeof evidence?.writeObservation !== 'function' ||
      typeof evidence.writeResult !== 'function') throw new TypeError('The managed browser and evidence writer are required');
  signal?.throwIfAborted();

  const { id: caseId, version: caseVersion, expectedBasis } = program;
  const pages = [];
  const steps = program.steps.map(({ pathname, action, assertions }, index) => ({ index: index + 1, pathname,
    ...(action && { action }), status: 'not-run', category: null, reason: null, observations: [],
    assertions: assertions.map(assertion => ({ ...assertion, status: 'not-run', evidenceRef: null })) }));
  const deadline = AbortSignal.timeout(45_000);
  const operation = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let lease, outcome = passed;
  const errors = [];
  const rememberError = error => { if (!errors.includes(error)) errors.push(error); };
  try {
    // Join managed startup. A caller-cancelled acquire wait can reject before the
    // manager has returned its lease or confirmed the startup rollback.
    lease = await manager.acquire();
    for (const [index, compiled] of program.steps.entries()) {
      const step = steps[index];
      const { url, action } = compiled;
      Object.assign(step, await executeStep(step, compiled, async () => lease.observe(url, {
        signal: operation, actionLimit: action ? 1 : 0, ...(action && { actionTarget: action }),
      }), evidence, pages, operation, rememberError));
      if (step.status === 'failed') {
        outcome = failed(step.category, step.reason);
        break;
      }
    }
  } catch (error) {
    rememberError(error);
    if (error?.code === 'CLEANUP_UNCONFIRMED') throw error;
    outcome = failed('environment', lease ? 'observation-failed' : 'lease-acquisition-failed');
  } finally {
    try { await lease?.release(); }
    catch (error) {
      if (signal?.aborted) rememberError(signal.reason);
      rememberError(error);
      if (errors.length > 1) throw new AggregateError(errors, 'Automation and lease cleanup failed');
      throw error;
    }
  }
  signal?.throwIfAborted();
  const result = { ...outcome, caseId, caseVersion, expectedBasis, steps, pages, edges: [], evidenceCommitted: true };
  try { await evidence.writeResult(result); }
  catch {
    signal?.throwIfAborted();
    return { ...result, ...failed('environment', 'evidence-commit-failed'), pages: [], steps: [], evidenceCommitted: false };
  }
  signal?.throwIfAborted();
  return result;
}

async function executeStep(step, compiled, observe, evidence, pages, operation, rememberError) {
  let observed;
  try {
    operation.throwIfAborted();
    observed = await observe();
    operation.throwIfAborted();
  } catch (error) {
    rememberError(error);
    if (error?.code === 'CLEANUP_UNCONFIRMED') throw error;
    return failed('environment', operation.aborted ? 'operation-aborted' : 'observation-failed');
  }
  const phases = observationPhases(observed, compiled);
  if (!phases) return failed('environment', 'invalid-observation');
  for (const [phase, snapshot] of phases) {
    const { url, accessibility, controls } = snapshot;
    const title = snapshot.title.trim().replace(/\s+/gu, ' ');
    const dom = snapshot.dom.replace(/\r\n?/gu, '\n').trim();
    try {
      operation.throwIfAborted();
      const artifacts = await evidence.writeObservation(snapshot);
      operation.throwIfAborted();
      const domArtifact = artifacts.find(artifact => artifact.kind === 'dom');
      if (!domArtifact || typeof domArtifact.filename !== 'string') throw new Error('Missing DOM artifact');
      const stateHash = createHash('sha256').update(JSON.stringify([title, dom, accessibility, controls])).digest('hex');
      pages.push({ url, title, stateHash, artifacts, phase, step: step.index });
      step.observations.push({ url, stateHash, phase });
      for (const row of step.assertions) {
        if (row.phase !== phase) continue;
        const ref = { url, stateHash, kind: row.field, ...(row.field === 'dom' && { filename: domArtifact.filename }) };
        checkAssertion(row, row.field === 'title' ? title : dom, ref);
      }
    } catch (error) {
      rememberError(error);
      return failed('environment', operation.aborted ? 'operation-aborted' : 'evidence-capture-failed');
    }
  }
  if (compiled.action && phases.length !== 2) return failed('locator', 'action-target-unresolved');
  if (step.assertions.some(row => row.status === 'failed')) return failed('product-difference', 'assertion-mismatch');
  return passed;
}
