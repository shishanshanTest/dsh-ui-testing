import test from 'node:test';
import assert from 'node:assert/strict';
import { designFromExploration } from '../src/explorer/b4-design.js';

const origin = 'http://localhost:41797';

function page(path, stateHash, dom, controls = []) {
  return {
    url: origin + path,
    title: path,
    stateHash,
    artifacts: [
      { kind: 'dom', filename: `${stateHash}-dom.txt` },
      { kind: 'png', filename: `${stateHash}-screenshot.png` },
    ],
    dom,
    accessibility: '- main',
    controls,
  };
}

const evidence = (path, stateHash, kind = 'dom') => ({
  url: origin + path,
  stateHash,
  kind,
  filename: `${stateHash}-${kind === 'dom' ? 'dom.txt' : 'screenshot.png'}`,
});

const graph = {
  pages: [
    page('/catalog?sort=asc', 'a', 'h1: Catalog\nbutton: Load more', [{ tag: 'button', label: 'Load more' }]),
    page('/catalog?sort=asc', 'b', 'h1: Catalog\nbutton: Load more\nsection: More results'),
    page('/details', 'c', 'h1: Details\nlabel: Retired banner'),
    page('/uncaptured', 'd', undefined),
  ],
  edges: [
    { from: origin + '/catalog?sort=asc', to: origin + '/details' },
    { from: origin + '/details', to: origin + '/missing/child' },
  ],
  actions: [{ url: origin + '/catalog?sort=asc', label: 'More results', kind: 'expand-menu', before: 'a', after: 'b', status: 'observed' }],
};

const requirementsText = `# Fixture requirements
- CAT-1: /catalog contains "h1: Catalog"
* CAT-2: /catalog not-contains "retired banner"
DET-1: /details not-contains "Retired banner"
MISSING: /missing contains "not captured"
UNCAPTURED: /uncaptured not-contains "Anything"`;

const design = (mode, input = graph, text = requirementsText) =>
  designFromExploration({ mode, graph: input, requirementsText: text });

const verdicts = result => result.mappings.map(row => [row.requirementId, row.mapping, row.status]);

// A prefix, query-dependent, case-folded, or missing-evidence match would change these verdicts.
test('requirement coverage separates pathname mappings from DOM verification', () => {
  const result = design('requirement');
  assert.deepEqual(verdicts(result), [
    ['CAT-1', 'mapped', 'conform'],
    ['CAT-2', 'mapped', 'conform'],
    ['DET-1', 'mapped', 'difference'],
    ['MISSING', 'unmapped', 'unverified'],
    ['UNCAPTURED', 'mapped', 'unverified'],
  ]);
  assert.deepEqual(result.coverage, {
    status: 'applicable', total: 5, mapped: 4, verified: 3, conform: 2, difference: 1, unverified: 2,
  });
  assert.deepEqual(result.differences.map(row => row.requirementId), ['DET-1']);
  assert.equal(result.findings.length, 0);
});

// Using ARIA or filename presence as DOM, or citing PNG as the predicate source, would pass the wrong assertion.
test('verdicts cite only recorded DOM artifacts and preserve distinct per-state receipts', () => {
  const [catalog, , details, missing, uncaptured] = design('requirement').mappings;
  assert.deepEqual(catalog.evidenceRefs, [evidence('/catalog?sort=asc', 'a'), evidence('/catalog?sort=asc', 'b')]);
  assert.deepEqual(catalog.observations.map(({ stateHash, status }) => [stateHash, status]), [
    ['a', 'conform'], ['b', 'conform'],
  ]);
  assert.deepEqual(details.evidenceRefs, [evidence('/details', 'c')]);
  assert.deepEqual(missing.observations, []);
  assert.equal(uncaptured.reason, 'dom-missing');
  assert.deepEqual(uncaptured.evidenceRefs, []);
});

// Picking the first matching state (or treating an empty capture as missing) would suppress a demonstrated difference.
test('a captured failure is a difference even when another state conforms or lacks DOM', () => {
  const input = { pages: [...graph.pages, page('/catalog?sort=desc', 'e', ''), page('/catalog', 'f', undefined)], edges: [] };
  const { mappings: [mapping] } = design('requirement', input, 'CAT: /catalog contains "Catalog"');
  assert.equal(mapping.status, 'difference');
  assert.deepEqual(mapping.observations.map(({ stateHash, status }) => [stateHash, status]), [
    ['a', 'conform'], ['b', 'conform'], ['e', 'difference'], ['f', 'unverified'],
  ]);
  assert.equal(mapping.evidenceRefs.at(-1).filename, 'e-dom.txt');
});

// A single conforming snapshot cannot turn another unevidenced state into a verified result.
test('captured matching DOM cannot verify a pathname with additional uncaptured states', () => {
  const input = { pages: [page('/catalog', 'a', 'Catalog'), page('/catalog', 'b', null)], edges: [] };
  const { mappings: [mapping] } = design('requirement', input, 'CAT: /catalog contains "Catalog"');
  assert.equal(mapping.mapping, 'mapped');
  assert.equal(mapping.status, 'unverified');
  assert.equal(mapping.reason, 'dom-incomplete');
});

// Dropping the engine normalization fallback (or preferring it to inline data) would reverse at least one check.
test('reads normalized engine states by stateHash only as fallback to inline observation fields', () => {
  const { dom, controls, accessibility, ...rawPage } = graph.pages[0];
  const input = {
    pages: [rawPage, { ...rawPage, url: origin + '/inline', dom: 'Different' }],
    states: [{ hash: 'a', dom, controls, accessibility }],
    edges: [],
  };
  const result = design('requirement', input, 'A: /catalog contains "Catalog"\nB: /inline contains "Catalog"');
  assert.deepEqual(verdicts(result), [['A', 'mapped', 'conform'], ['B', 'mapped', 'difference']]);
});

// Accepting prose, empty literals, ambiguous IDs, or URL queries as authored assertions would poison coverage.
test('DSL decodes quoted literals, keeps source lines, and reports rejected text', () => {
  const input = { pages: [page('/', 'a', 'say "hello"\nnext')], edges: [] };
  const text = `# Rules\r\n\r\n+ Quote_1: / contains "say \\"hello\\"\\nnext"\r\n\r\nSome unstructured prose.\r\nQ: /?at=x contains "say"\r\nDUP: / contains "say"\r\nDUP: / not-contains "say"\r\nE: / contains ""`;
  const result = design('requirement', input, text);
  assert.deepEqual(verdicts(result), [['Quote_1', 'mapped', 'conform']]);
  const [requirement] = result.requirements;
  assert.equal(requirement.source.kind, 'requirement');
  assert.equal(requirement.source.line, 3);
  assert.equal(requirement.source.text, text.split('\r\n')[2]);
  assert.equal(requirement.confirmation, 'provided');
  assert.deepEqual(result.diagnostics.map(({ line }) => line), [5, 6, 7, 8, 9]);
});

// Report generation must not promote observations or supplied JSON snippets into a live test result.
test('requirement candidate cases link back to supplied expectations without inheriting verdicts', () => {
  const result = design('requirement');
  const point = result.testPoints.find(row => row.requirementId === 'DET-1');
  const candidate = result.testCases.find(row => row.requirementId === 'DET-1');
  assert.equal(point.source.kind, 'requirement');
  assert.equal(point.confirmation, 'provided');
  assert.equal(candidate.testPointId, point.id);
  assert.equal(candidate.status, 'candidate');
  assert.deepEqual(candidate.expected, { operator: 'not-contains', text: 'Retired banner' });
  assert.deepEqual(candidate.evidenceRefs, [evidence('/details', 'c')]);
  assert.deepEqual(result.pendingConfirmations.map(row => row.requirementId), ['MISSING', 'UNCAPTURED']);
});

// Discovery must produce a usable design without creating rules, business differences, or a coverage denominator.
test('discovery designs observation-only cases with explicit pending expectations', () => {
  const result = design('discovery');
  assert.equal(result.coverage.status, 'not-applicable');
  assert.equal(result.coverage.total, null);
  for (const field of ['requirements', 'mappings', 'differences', 'diagnostics']) assert.deepEqual(result[field], []);
  const controlPoint = result.testPoints.find(row => row.description.includes('Load more'));
  assert.equal(controlPoint.source.kind, 'observation');
  assert.equal(controlPoint.confirmation, 'pending');
  const controlCase = result.testCases.find(row => row.testPointId === controlPoint.id);
  assert.equal(controlCase.expected, null);
  assert.ok(controlCase.steps.length > 0);
  assert.ok(result.pendingConfirmations.some(row => row.testPointId === controlPoint.id));
  const unvisited = result.findings.find(row => row.kind === 'navigation' && row.targetUrl.endsWith('/missing/child'));
  assert.equal(unvisited.observation.status, 'unvisited');
  assert.ok(!unvisited.evidenceRefs.some(({ url }) => url === unvisited.targetUrl));
});

// The edge was discovered in one state; a denied traversal must not inherit a separately observed destination.
test('navigation findings preserve source-state evidence and explicit unexplored reasons', () => {
  const input = {
    pages: graph.pages,
    edges: [{ from: origin + '/catalog?sort=asc', to: origin + '/details', fromState: 'b',
      phase: 'after', visited: false, reason: 'out-of-scope' }],
  };
  const finding = design('discovery', input).findings.find(row => row.kind === 'navigation');
  assert.equal(finding.observation.status, 'unvisited');
  assert.equal(finding.observation.reason, 'out-of-scope');
  assert.equal(finding.observation.fromState, 'b');
  assert.deepEqual(finding.evidenceRefs, [evidence('/catalog?sort=asc', 'b'), evidence('/catalog?sort=asc', 'b', 'png')]);
});

// Looking up action evidence by pathname rather than state hash would lose the paired observation.
test('action candidate preserves before and after evidence without approving a transition', () => {
  const { testPoints, testCases } = design('discovery');
  const point = testPoints.find(row => row.kind === 'action');
  const candidate = testCases.find(row => row.testPointId === point.id);
  assert.equal(point.confirmation, 'pending');
  assert.equal(candidate.expected, null);
  assert.deepEqual(point.evidenceRefs, [
    evidence('/catalog?sort=asc', 'a'), evidence('/catalog?sort=asc', 'a', 'png'),
    evidence('/catalog?sort=asc', 'b'), evidence('/catalog?sort=asc', 'b', 'png'),
  ]);
  assert.deepEqual(candidate.evidenceRefs, point.evidenceRefs);
});

// Reclassifying an observation as a new requirement would change the hybrid denominator and difference list.
test('hybrid keeps requirement verdicts and adds only unlinked observation findings', () => {
  const result = design('hybrid', graph, 'CAT: /catalog contains "Catalog"');
  assert.deepEqual(verdicts(result), [['CAT', 'mapped', 'conform']]);
  assert.equal(result.coverage.total, 1);
  assert.deepEqual(result.differences, []);
  const unmatched = result.findings.find(row => row.kind === 'page' && row.url.endsWith('/details'));
  assert.deepEqual(unmatched.linkedRequirementIds, []);
  assert.ok(!result.findings.some(row => row.kind === 'page' && row.url.includes('/catalog')));
  assert.ok(result.findings.some(row => row.kind === 'action'));
});

// Shared entrypoint must not generate any assets in graph-only mode.
test('explorer-only and an empty requirement input do not invent requirements', () => {
  const result = design('explorer-only');
  for (const field of ['requirements', 'mappings', 'differences', 'findings', 'testPoints', 'testCases', 'pendingConfirmations', 'diagnostics']) {
    assert.deepEqual(result[field], []);
  }
  assert.equal(result.coverage.status, 'not-applicable');
  assert.equal(designFromExploration({ mode: 'requirement', graph }).coverage.status, 'not-applicable');
  assert.throws(() => design('typo'), TypeError);
});

test('analysis is deterministic and does not change the graph', () => {
  const copy = structuredClone(graph);
  function freeze(value) {
    if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  assert.deepEqual(design('hybrid', freeze(copy)), design('hybrid'));
  assert.deepEqual(copy, graph);
});
