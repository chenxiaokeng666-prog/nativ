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
const dialects = ['claude', 'codex', 'gemini', 'antigravity'];
test('agent_type is subagent on every dialect, even with NATIV_ROLE=pm', () => {
  for (const d of dialects) {
    assert.equal(callerOf({ agent_type: 'worker' }, {}, d), 'subagent', d);
    assert.equal(callerOf({ agent_type: 'worker' }, { NATIV_ROLE: 'pm' }, d), 'subagent', d);
  }
});
test('only claude is pm without a role', () => {
  assert.equal(callerOf({}, {}, 'claude'), 'pm');
  for (const d of ['codex', 'gemini', 'antigravity']) {
    assert.equal(callerOf({}, {}, d), 'unknown', d);
    assert.equal(callerOf({}, { NATIV_ROLE: 'pm' }, d), 'pm', d);
  }
});
test('non-pm NATIV_ROLE is worker-run on every dialect', () => {
  for (const d of dialects) assert.equal(callerOf({}, { NATIV_ROLE: 'backend' }, d), 'worker-run', d);
});
test('spawned-run env markers without a role are worker-run', () => {
  for (const d of dialects) {
    assert.equal(callerOf({}, { NATIV_RUN_ID: 'run-1' }, d), 'worker-run', d);
    assert.equal(callerOf({}, { NATIV_AGENT_ID: 'a-1' }, 'claude'), 'pm');
    assert.equal(callerOf({}, { NATIV_ROLE: 'pm', NATIV_RUN_ID: 'run-1' }, d), 'pm', d);
  }
  assert.equal(callerOf({}, { NATIV_ROLE: '  ', NATIV_TASK_ID: 't' }, 'claude'), 'worker-run');
});
test('flags cannot raise identity', () => {
  const p = { agent_type: 'worker', argv: ['--role', 'pm'], flags: { role: 'pm' } };
  assert.equal(callerOf(p, {}, 'claude'), 'subagent');
  assert.equal(callerOf({ role: 'pm' }, {}, 'gemini'), 'unknown');
});
test('PM_ONLY_VERBS list', () => {
  assert.deepEqual([...PM_ONLY_VERBS].sort(), [
    'card open', 'decide', 'dev link', 'dev unlink', 'escalation settle', 'finding answer',
    'parts off', 'parts on',
    'release prepare', 'skills map', 'task answer',
  ]);
});

let failed = 0;
for (const [name, fn] of cases) {
  try { fn(); console.log('ok', name); } catch (e) { failed++; console.log('FAIL', name, e.message); }
}
process.exit(failed ? 1 : 0);
