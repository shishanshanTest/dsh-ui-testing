const modes = new Set(['explorer-only', 'discovery', 'requirement', 'hybrid']);
const ruleLine = /^(?:[-+*]\s+)?([a-z\d][a-z\d_-]*):\s+(\/\S*)\s+(contains|not-contains)\s+(".*")$/i;

function parseRequirements(text) {
  const requirements = [];
  const diagnostics = [];
  const ids = new Map();
  for (const [index, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed || /^#{1,6}(?:\s|$)/.test(trimmed)) continue;
    const match = ruleLine.exec(trimmed);
    if (match) {
      const [, id, pathname, operator, literal] = match;
      let expected;
      try { expected = JSON.parse(literal); } catch { /* Not a JSON string literal. */ }
      if (typeof expected === 'string' && expected.length > 0 &&
          !/[?#\\\u0000-\u001f\u007f]|%(?![\da-f]{2})/i.test(pathname) && !pathname.startsWith('//') &&
          URL.parse(pathname, 'https://example.invalid')?.pathname === pathname) {
        requirements.push({ id, pathname, check: { operator: operator.toLowerCase(), text: expected },
          source: { kind: 'requirement', line, text: raw }, confirmation: 'provided' });
        ids.set(id, (ids.get(id) ?? 0) + 1);
        continue;
      }
    }
    diagnostics.push({ line, text: raw, reason: 'invalid-requirement' });
  }
  for (const { id, source: { line, text } } of requirements) {
    if (ids.get(id) > 1) diagnostics.push({ line, text, reason: 'duplicate-id' });
  }
  return { requirements: requirements.filter(({ id }) => ids.get(id) === 1),
    diagnostics: diagnostics.sort((a, b) => a.line - b.line) };
}

function groupBy(values, keyFor) {
  const groups = new Map();
  for (const value of values) {
    const key = keyFor(value);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(value);
  }
  return groups;
}

function evidenceFor(pages, requiredKind) {
  const refs = new Map();
  for (const { url, stateHash, artifacts = [] } of pages) {
    for (const { kind, filename } of artifacts) {
      if ((requiredKind && kind !== requiredKind) || !kind || !filename) continue;
      const ref = { url, stateHash, kind, filename };
      refs.set(JSON.stringify(ref), ref);
    }
  }
  return [...refs.values()];
}

function mapRequirement({ id, pathname, check }, matches) {
  const captured = [];
  const observations = matches.map(page => {
    const { url, stateHash, dom } = page;
    if (typeof dom !== 'string') return { url, stateHash, status: 'unverified', reason: 'dom-missing', evidenceRefs: [] };
    captured.push(page);
    const contains = dom.includes(check.text);
    return { url, stateHash, status: contains === (check.operator === 'contains') ? 'conform' : 'difference',
      evidenceRefs: evidenceFor([page], 'dom') };
  });
  let status = 'unverified';
  let reason = 'pathname-not-observed';
  if (observations.some(row => row.status === 'difference')) {
    status = 'difference';
    reason = 'dom-check-failed';
  } else if (captured.length > 0 && captured.length === matches.length) {
    status = 'conform';
    reason = 'dom-check-matched';
  } else if (matches.length > 0) {
    reason = captured.length > 0 ? 'dom-incomplete' : 'dom-missing';
  }
  return { requirementId: id, pathname, mapping: matches.length ? 'mapped' : 'unmapped', status, reason,
    evidenceRefs: evidenceFor(captured, 'dom'), observations };
}

function coverageFor(mappings) {
  const total = mappings.length;
  if (!total) return { status: 'not-applicable', total: null, mapped: null, verified: null,
    conform: null, difference: null, unverified: null };
  const mapped = mappings.filter(row => row.mapping === 'mapped').length;
  const conform = mappings.filter(row => row.status === 'conform').length;
  const difference = mappings.filter(row => row.status === 'difference').length;
  const verified = conform + difference;
  return { status: 'applicable', total, mapped, verified, conform, difference, unverified: total - verified };
}

function discoverFindings(graph, pages, linkedPaths) {
  const findings = [];
  const pagesByUrl = groupBy(pages, page => page.url);
  const append = (kind, url, description, observation, evidenceRefs, targetUrl) => {
    findings.push({ id: `observation-${findings.length + 1}`, kind, url, ...(targetUrl ? { targetUrl } : {}),
      description, observation, evidenceRefs, linkedRequirementIds: [],
      source: { kind: 'observation' }, confirmation: 'pending' });
  };
  for (const page of pages) {
    const { url, pathname, title, stateHash, accessibility, controls } = page;
    const refs = evidenceFor([page]);
    if (!linkedPaths.has(pathname)) {
      append('page', url, `Review page state for ${title || pathname || url}`,
        { title, stateHash, accessibilityCaptured: typeof accessibility === 'string' && accessibility.length > 0 }, refs);
    }
    for (const { label, tag, role, type, disabled } of controls ?? []) {
      append('control', url, `Review ${role || tag || 'control'} ${label || '(unlabelled)'}`,
        { stateHash, label, tag, role, type, disabled }, refs);
    }
  }
  for (const { from, to, fromState, phase, visited, status, reason } of graph.edges) {
    const sources = (pagesByUrl.get(from) ?? []).filter(page => !fromState || page.stateHash === fromState);
    const targets = pagesByUrl.get(to) ?? [];
    const edgeObserved = visited ?? (!reason && targets.length > 0);
    append('navigation', from, `Review navigation to ${to}`,
      { status: status ?? (edgeObserved ? 'observed' : 'unvisited'), fromState, phase, reason },
      evidenceFor(edgeObserved ? [...sources, ...targets] : sources), to);
  }
  for (const { url, label, kind, before, after, status, reason } of graph.actions ?? []) {
    const snapshots = pagesByUrl.get(url) ?? [];
    const paired = [before, after].flatMap(hash => hash ? snapshots.filter(page => page.stateHash === hash) : []);
    append('action', url, `Review ${label || kind || 'discovered action'}`,
      { kind, label, before, after, status, reason }, evidenceFor(paired));
  }
  return findings;
}

const observationSteps = {
  page: ['Review the recorded page state and available DOM/ARIA evidence.', 'Confirm which visible elements and landmarks should persist.'],
  control: ['Locate the control in the recorded state and review its name and enabled state.', 'Confirm its intended behavior and prerequisites before interacting.'],
  navigation: ['Review the source link and destination evidence, if captured.', 'Confirm the intended destination and whether traversal is in scope.'],
  action: ['Compare the captured before/after states, if available.', 'Confirm the intended state change and whether the action may be repeated.'],
};

/**
 * Pure B4 design: no I/O, artifact reads, browser work, or candidate execution.
 * Input: graph.pages observations {url,title,stateHash,artifacts:[{kind,filename}],
 * dom,accessibility,controls}; graph.states [{hash,dom,accessibility,controls}]
 * supplies fallback fields; graph.edges [{from,to,fromState?,phase?,visited?,
 * status?,reason?}]; optional graph.actions [{url,label,kind,before?,after?,status?,reason?}], with state
 * hashes resolved only against observations of the same action URL.
 *
 * DSL: `REQ-1: /pathname contains "JSON-escaped literal"` or `not-contains`.
 * Case-sensitive ID (letters, digits, underscores and hyphens) starts with a
 * letter or digit. Blank lines and ATX Markdown headings are ignored; list
 * markers -, + and * are optional. Invalid lines and all duplicate IDs are
 * excluded and reported with 1-based source lines. Pathnames are canonical /
 * paths, exact and case-sensitive: no URL, query, fragment, or wildcard
 * expansion. DOM predicates compare a nonempty case-sensitive literal only
 * against the captured DOM string (not live UI, ARIA, title, or screenshot).
 *
 * Output: {mode,requirements,mappings,coverage,differences,findings,testPoints,
 * testCases,pendingConfirmations,diagnostics}. Explorer-only generates no
 * design. Discovery ignores requirement input; requirement mode designs from
 * that input; hybrid additionally surfaces unlinked observations. Page-level
 * findings are unlinked if no requirement maps their pathname; more granular
 * findings are not linked merely by sharing a pathname. Evidence refs are
 * {url,stateHash,kind,filename}; no synthetic filenames or DOM dumps.
 * Mapping is pathname presence; verification is separate: a captured
 * mismatch is difference, all matching captured states conform, and absent
 * or incomplete evidence with no contradiction is unverified. Coverage verified
 * counts conform + difference, not mappings. No requirements => N/A counts.
 * Source and confirmation are independent: `provided` is a caller-supplied
 * expectation, not approval; observation-only candidates are `pending` with
 * no assertion. Candidate cases are not execution verdicts.
 */
export function designFromExploration({ mode, graph, requirementsText = '' }) {
  if (!modes.has(mode)) throw new TypeError(`Unknown B4 design mode: ${mode}`);
  const usesRequirements = mode === 'requirement' || mode === 'hybrid';
  const { requirements, diagnostics } = usesRequirements ? parseRequirements(requirementsText) : { requirements: [], diagnostics: [] };
  const mappings = [];
  const testPoints = [];
  const testCases = [];
  const pendingConfirmations = [];
  const linkedPaths = new Set();
  const states = new Map(graph.states?.map(state => [state.hash, state]));
  const pages = mode === 'explorer-only' ? [] : graph.pages.map(page => ({
    ...states.get(page.stateHash), ...page, pathname: URL.parse(page.url)?.pathname,
  }));

  function addCandidate(point, steps, pendingReason) {
    testPoints.push(point);
    const expectedBasis = point.requirementId ? {type:'provided-requirement',reference:point.requirementId} : {type:'pending-confirmation'};
    testCases.push({ ...point, id: `case-${point.id}`, testPointId: point.id, status: 'candidate',
      title:point.description, preconditions:['Use the authorized local fixture and the referenced page or state.'], steps,
      expectedResult:point.expected ?? 'Pending: confirm intended behaviour before adding an assertion.',
      expectedBasis, requirementRefs: point.requirementId?[point.requirementId]:[] });
    if (pendingReason) {
      pendingConfirmations.push({ testPointId: point.id, source: point.source, confirmation: 'pending',
        requirementId: point.requirementId, findingId: point.findingId, reason: pendingReason });
    }
  }

  const pagesByPath = groupBy(pages, page => page.pathname);
  for (const requirement of requirements) {
    const { id, pathname, check, source, confirmation } = requirement;
    const mapping = mapRequirement(requirement, pagesByPath.get(pathname) ?? []);
    mappings.push(mapping);
    if (mapping.mapping === 'mapped') linkedPaths.add(pathname);
    addCandidate({ id: `requirement-${id}`, kind: 'requirement', requirementId: id, pathname,
      description: `Check captured DOM for ${pathname}`, expected: { ...check }, source, confirmation,
      evidenceRefs: mapping.evidenceRefs },
    [`Capture authorized DOM snapshots at ${pathname}.`, `Check that each snapshot satisfies ${check.operator} ${JSON.stringify(check.text)}.`],
    mapping.status === 'unverified' ? mapping.reason : undefined);
  }
  const findings = mode === 'discovery' || mode === 'hybrid' ? discoverFindings(graph, pages, linkedPaths) : [];
  for (const { id, kind, url, targetUrl, description, evidenceRefs, source, confirmation } of findings) {
    addCandidate({ id, kind, url, ...(targetUrl ? { targetUrl } : {}), findingId: id, description,
      expected: null, evidenceRefs, source, confirmation }, [...observationSteps[kind]], 'expected-behavior-not-provided');
  }
  return { mode, requirements, mappings, coverage: coverageFor(mappings),
    differences: mappings.filter(row => row.status === 'difference'), findings, testPoints, testCases, pendingConfirmations, diagnostics };
}
