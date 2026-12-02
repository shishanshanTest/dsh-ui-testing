const action = Object.freeze({ kind: 'expand-menu', label: 'More navigation' });
const initial = [
  Object.freeze({ phase: 'before', field: 'title', operator: 'equals', text: 'Community Library' }),
  Object.freeze({ phase: 'before', field: 'dom', operator: 'not-contains', text: 'a: Help desk' }),
];

function template(id, expectedLink) {
  const after = Object.freeze({ phase: 'after', field: 'dom', operator: 'contains', text: expectedLink });
  const step = Object.freeze({ pathname: '/', action, assertions: Object.freeze([...initial, after]) });
  return Object.freeze({ id, version: 1, steps: Object.freeze([step]) });
}

const cases = new Map([
  ['library-navigation', template('library-navigation', 'a: Help desk')],
  ['library-navigation-negative', template('library-navigation-negative', 'a: Archives desk')],
]);

/** Return a known fixture declaration, never an approval or execution authority. */
export function libraryAutomationCase(caseId) {
  return cases.get(caseId);
}
