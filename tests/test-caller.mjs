import assert from 'node:assert/strict';
import { callerOf, PM_ONLY_VERBS } from '../dist/core/caller.js';

const cases = [];
const test = (name, fn) => cases.push([name, fn]);

test('agent_type means subagent', () => {
  assert.equal(callerOf({ agent_type: 'worker' }, {}, 'claude'), 'subagent');
  assert.equal(callerOf({ agent_type: 'worker' }, { NATIV_ROLE: 'pm' }, 'claude'), 'subagent');
});
test('NATIV_ROLE other than pm is a worker run', () => {
  assert.equal(callerOf({}, { NATIV_ROLE: 'backend' }, 'claude'), 'worker-run');
});
test('main session is pm', () => {
  assert.equal(callerOf({}, {}, 'claude'), 'pm');
  assert.equal(callerOf({}, { NATIV_ROLE: 'pm' }, 'claude'), 'pm');
});
test('other CLI needs NATIV_ROLE=pm', () => {
  assert.equal(callerOf({}, {}, 'gemini'), 'unknown');
  assert.equal(callerOf({}, { NATIV_ROLE: 'pm' }, 'gemini'), 'pm');
});
test('flags cannot raise identity', () => {
  const p = { agent_type: 'worker', argv: ['--role', 'pm'], flags: { role: 'pm' } };
  assert.equal(callerOf(p, {}, 'claude'), 'subagent');
  assert.equal(callerOf({ role: 'pm' }, {}, 'gemini'), 'unknown');
});
test('PM_ONLY_VERBS list', () => {
  assert.deepEqual([...PM_ONLY_VERBS].sort(), [
    'card open', 'decide', 'escalation settle', 'parts off', 'parts on',
    'release prepare', 'skills map', 'task answer',
  ]);
});

let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); console.log('ok', name); } catch (e) { failed++; console.log('FAIL', name, e.message); }
}
process.exit(failed ? 1 : 0);
