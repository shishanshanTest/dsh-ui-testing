import { redactDesignText } from './redaction.js';

const MAX_REFS_PER_ROW = 4;
const MAX_EVIDENCE_REFS_PER_ROW = 16;
const exact = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const boundedList = (value, max, min = 0) => Array.isArray(value) && value.length >= min && value.length <= max;

function readText(value, max) {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\u0000-\u001f\u007f]/.test(value) ||
      Buffer.byteLength(value) > max || !value.trim() || redactDesignText(value) !== value) throw new Error('Invalid model text');
  return value.trim();
}

function resolveSources(ids, sources) {
  if (!boundedList(ids, MAX_REFS_PER_ROW, 1) || new Set(ids).size !== ids.length) throw new Error('Invalid source citations');
  const sourceRefs = [], evidenceRefs = new Map();
  for (const id of ids) {
    const reference = sources.get(id);
    if (!reference) throw new Error('Unrecognized source citation');
    sourceRefs.push(reference.source);
    for (const ref of reference.evidenceRefs) evidenceRefs.set(JSON.stringify(ref), ref);
  }
  return { sourceRefs, evidenceRefs: [...evidenceRefs.values()].slice(0, MAX_EVIDENCE_REFS_PER_ROW),
    ...(evidenceRefs.size > MAX_EVIDENCE_REFS_PER_ROW ? { evidenceRefsLimited: true } : {}) };
}

function notes(value, sources) {
  if (!boundedList(value, 12)) throw new Error('Invalid model notes');
  return value.map(row => {
    if (!exact(row, ['text', 'sourceRefs'])) throw new Error('Invalid model note');
    return { text: readText(row.text, 640), ...resolveSources(row.sourceRefs, sources), confirmation: 'pending' };
  });
}

export function validateDesignOutput(raw, sources, maxOutputBytes) {
  if (typeof raw !== 'string' || raw.length > maxOutputBytes || !raw.isWellFormed() || Buffer.byteLength(raw) > maxOutputBytes) return;
  try {
    const output = JSON.parse(raw);
    if (!exact(output, ['schemaVersion', 'analyst', 'designer', 'reviewer']) || output.schemaVersion !== 1 ||
        !exact(output.analyst, ['notes']) || !exact(output.designer, ['testCases']) || !exact(output.reviewer, ['questions']) ||
        !boundedList(output.designer.testCases, 16, 1)) return;
    const analyst = { notes: notes(output.analyst.notes, sources) };
    const reviewer = { questions: notes(output.reviewer.questions, sources), validation: 'accepted' };
    const testCases = output.designer.testCases.map((row, index) => {
      if (!exact(row, ['title', 'preconditions', 'steps', 'expectedResult', 'sourceRefs']) ||
          !boundedList(row.preconditions, 6) || !boundedList(row.steps, 8, 1)) throw new Error('Invalid model case');
      const links = resolveSources(row.sourceRefs, sources);
      return { id: `ai-case-${index + 1}`, source: { kind: 'inferred' }, ...links,
        status: 'candidate', confirmation: 'pending', title: readText(row.title, 240),
        preconditions: row.preconditions.map(text => readText(text, 400)), steps: row.steps.map(text => readText(text, 400)),
        expected: null, expectedResult: 'Pending: confirm intended behaviour before adding an assertion.',
        expectedBasis: { type: 'pending-confirmation' }, proposedExpectedResult: readText(row.expectedResult, 640),
        requirementRefs: links.sourceRefs.flatMap(ref => ref.kind === 'requirement' ? [ref.requirementId] : []) };
    });
    return { status: 'generated', analyst, testCases, reviewer };
  } catch { return undefined; }
}
