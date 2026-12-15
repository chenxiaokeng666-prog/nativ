// The frozen-failure list is valid and the judging function behaves.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { judgeSuite, SUITE_NAMES } from './run-all.mjs';

const known = JSON.parse(readFileSync(new URL('./known-failures.json', import.meta.url), 'utf8'));
assert.ok(Array.isArray(known), 'list is an array; empty once every frozen suite passes');
for (const entry of known) {
  assert.ok(SUITE_NAMES.includes(entry.suite), `${entry.suite} is not a registered suite`);
  assert.ok(typeof entry.reason === 'string' && entry.reason.trim(), `${entry.suite} needs a reason`);
}
assert.equal(new Set(known.map((k) => k.suite)).size, known.length, 'no duplicate suites');

const list = [{ suite: 'a', reason: 'r' }];
assert.equal(judgeSuite('a', false, list), 'known-failure');
assert.equal(judgeSuite('b', false, list), 'failed');
assert.equal(judgeSuite('a', true, list), 'now-passes');
assert.equal(judgeSuite('b', true, list), 'passed');
console.log('known-failures: ok');
