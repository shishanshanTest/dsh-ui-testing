import { designFromExploration } from '../explorer/b4-design.js';
import { addProseReviewTemplates, buildDesignPrompt, withoutCodeFences } from './prompt.js';
import { corroboratedGraph } from './graph.js';
import { validateDesignOutput } from './output.js';

const MODES = new Set(['explorer-only', 'discovery', 'requirement', 'hybrid']);
const EMPTY_GRAPH = { pages: [], states: [], edges: [], actions: [] };
const MAX_REQUIREMENTS_BYTES = 64 * 1024;
const MAX_OUTPUT_BYTES = 24 * 1024;
const resultStatus = (status, code) => ({ status, code, testCases: [] });

/**
 * Pure V1 design. The only external operation is one injected completion call.
 * The trusted caller authorizes and bounds that call and owns any observed graph.
 * Omit the graph for requirement-only; that path never acquires a page or lease.
 * The model cannot alter the deterministic B4 requirements, coverage or findings.
 */
export async function designWithAI({ mode, graph, requirementsText = '', complete, signal }) {
  if (!MODES.has(mode)) throw new TypeError('Unknown test design mode');
  signal?.throwIfAborted();
  if (mode === 'explorer-only') return null;
  const usesRequirements = mode === 'requirement' || mode === 'hybrid';
  if (!usesRequirements) requirementsText = '';
  if (typeof requirementsText !== 'string' || requirementsText.length > MAX_REQUIREMENTS_BYTES ||
      !requirementsText.isWellFormed() || requirementsText.includes('\0') ||
      Buffer.byteLength(requirementsText) > MAX_REQUIREMENTS_BYTES) throw new TypeError('Invalid requirements text');
  requirementsText = withoutCodeFences(requirementsText);
  if (graph == null && mode === 'requirement') graph = EMPTY_GRAPH;
  if (!Array.isArray(graph?.pages) || !Array.isArray(graph?.edges)) throw new TypeError('Invalid design graph');

  const result = {
    ...designFromExploration({ mode, graph: corroboratedGraph(graph), requirementsText }),
    observationStatus: graph.pages.length > 0 ? 'observed' : 'unobserved',
  };
  addProseReviewTemplates(result);
  if (typeof complete !== 'function') return { ...result, ai: resultStatus('unavailable', 'MODEL_UNAVAILABLE') };
  const { system, prompt, sources } = buildDesignPrompt(result, requirementsText);
  if (!sources.size) return { ...result, ai: resultStatus('unavailable', 'NO_DESIGN_SOURCES') };
  let output, receipt;
  try {
    output = await complete({ system, prompt, signal, maxOutputBytes: MAX_OUTPUT_BYTES, onReceipt(value) { receipt=value; } });
  } catch (error) {
    signal?.throwIfAborted();
    const ai = error?.code === 'AI_UNAVAILABLE' ? resultStatus('unavailable', 'MODEL_UNAVAILABLE') :
      error?.code === 'AI_OUTPUT_LIMIT' ? resultStatus('failed', 'MODEL_OUTPUT_INVALID') : resultStatus('failed', 'MODEL_COMPLETION_FAILED');
    return { ...result, ai };
  }
  signal?.throwIfAborted();
  const ai = validateDesignOutput(output, sources, MAX_OUTPUT_BYTES);
  return { ...result, ai: { ...(ai ?? resultStatus('failed', 'MODEL_OUTPUT_INVALID')), ...(receipt?{receipt}:{}) } };
}
