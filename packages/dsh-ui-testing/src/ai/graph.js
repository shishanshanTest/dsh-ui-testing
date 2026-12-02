const STATE_HASH = /^[a-f\d]{64}$/;
const FILE = /^[a-z\d][a-z\d._-]{0,127}$/i;
const MIB = 1024 * 1024;
const KIND = new Map([
  ['dom', ['.txt', 'text/plain', 2 * MIB]],
  ['accessibility', ['.json', 'application/json', MIB]],
  ['controls', ['.json', 'application/json', MIB]],
  ['png', ['.png', 'image/png', 8 * MIB]],
]);

/**
 * Keep B4 page/state identity but require a usable, unique run-local artifact
 * before a captured DOM string can verify a requirement. The graph producer
 * witnesses artifact contents; this layer does not open files or attest bytes.
 */
export function corroboratedGraph(graph) {
  const artifactCounts = new Map();
  const artifactsOf = page => Array.isArray(page.artifacts) ? page.artifacts : [];
  for (const page of graph.pages) {
    for (const artifact of artifactsOf(page)) {
      const filename = artifact?.filename;
      if (typeof filename === 'string') artifactCounts.set(filename, (artifactCounts.get(filename) ?? 0) + 1);
    }
  }
  return { ...graph, pages: graph.pages.map(page => {
    const url = typeof page.url === 'string' ? URL.parse(page.url) : null;
    const artifacts = url && ['http:', 'https:', 'file:'].includes(url.protocol) && !url.username && !url.password &&
      typeof page.stateHash === 'string' && STATE_HASH.test(page.stateHash) ? artifactsOf(page).filter(artifact => {
        const { kind, filename, mediaType, sizeBytes, sha256 } = artifact ?? {};
        const [extension, mime, maxBytes] = KIND.get(kind) ?? [];
        return extension && typeof filename === 'string' && FILE.test(filename) && filename.endsWith(extension) &&
          artifactCounts.get(filename) === 1 && mediaType === mime && Number.isSafeInteger(sizeBytes) &&
          sizeBytes >= 0 && sizeBytes <= maxBytes && typeof sha256 === 'string' && STATE_HASH.test(sha256);
      }) : [];
    // Explicit undefined also blocks a state-level fallback DOM capture in B4.
    return { ...page, artifacts, ...(!artifacts.some(a => a.kind === 'dom') ? { dom: undefined } : {}) };
  }) };
}
