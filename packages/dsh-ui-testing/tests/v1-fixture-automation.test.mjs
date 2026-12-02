import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { compileAutomationCase } from '../src/automation/index.js';

const catalogue = () => import('../src/host/fixture-automation.js');
const scope = { allowedUrls: ['http://127.0.0.1:43123/'] };
const fixture = new URL('../fixtures/library/index.html', import.meta.url);

function admitted(template) {
  return { ...template, status: 'approved', expectedBasis: { type: 'human-review', reference: 'owner-review-1' } };
}

test('offers only the two versioned library cases without supplying implicit approval', async () => {
  const { libraryAutomationCase } = await catalogue();
  for (const unknown of [undefined, 'library-navigation-missing', '__proto__', 'constructor', ['library-navigation']]) {
    assert.equal(libraryAutomationCase(unknown), undefined);
  }
  for (const id of ['library-navigation', 'library-navigation-negative']) {
    const template = libraryAutomationCase(id);
    assert.equal(template.id, id);
    assert.equal(template.version, 1);
    assert.equal(Object.hasOwn(template, 'status'), false);
    assert.equal(Object.hasOwn(template, 'expectedBasis'), false);
    assert.throws(() => compileAutomationCase(template, scope), { code: 'AUTOMATION_DESIGN' });
    const program = compileAutomationCase(admitted(template), scope);
    assert.equal(program.id, id);
    assert.deepEqual(program.steps.map(step => step.url), scope.allowedUrls);
    assert.throws(() => { template.steps[0].action.label = 'Changed label'; }, TypeError);
    assert.throws(() => { template.steps[0].assertions[0].text = 'Changed expectation'; }, TypeError);
    assert.throws(() => { template.steps.push({}); }, TypeError);
  }
});

test('positive and negative cases match fixture title and menu; only the explicit after expectation differs', async () => {
  const { libraryAutomationCase } = await catalogue();
  const markup = await readFile(fixture, 'utf8');
  const fixtureTitle = /<title>([^<]+)<\/title>/u.exec(markup)[1];
  const [, trigger, linkText] = /<details data-b4-action><summary>([^<]+)<\/summary>.*?<a href="\/help\.html">([^<]+)<\/a>.*?<\/details>/u.exec(markup);
  const [positive] = libraryAutomationCase('library-navigation').steps;
  const [negative] = libraryAutomationCase('library-navigation-negative').steps;
  assert.deepEqual(positive, {
    pathname: '/', action: { kind: 'expand-menu', label: trigger },
    assertions: [
      { phase: 'before', field: 'title', operator: 'equals', text: fixtureTitle },
      { phase: 'before', field: 'dom', operator: 'not-contains', text: `a: ${linkText}` },
      { phase: 'after', field: 'dom', operator: 'contains', text: `a: ${linkText}` },
    ],
  });
  const { text: wrongText, ...negativeFields } = negative.assertions.at(-1);
  assert.notEqual(wrongText, positive.assertions.at(-1).text);
  assert.equal(markup.includes(wrongText.slice('a: '.length)), false);
  assert.deepEqual({ ...negative, assertions: [...negative.assertions.slice(0, -1),
    { ...negativeFields, text: positive.assertions.at(-1).text }] }, positive);
});
