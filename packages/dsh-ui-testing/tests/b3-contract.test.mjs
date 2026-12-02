import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureSandbox } from '../src/browser/b3-fixture-contract.js';

test('B3 sandbox permits only the nominated numeric loopback control port', () => {
  const policy=fixtureSandbox(41797);
  assert.match(policy,/\(deny network\*\)/);
  assert.equal(policy.match(/localhost:41797/g)?.length,2);
  assert.doesNotMatch(policy,/localhost:\*/);
  assert.throws(()=>fixtureSandbox('41797"'),TypeError);
});
