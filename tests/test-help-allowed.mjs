import assert from 'node:assert/strict';
import { staticGuard } from '../dist/core/hooks/static-guard.js';
import { evaluateHookPayload } from '../dist/core/enforcement-roles.js';

delete process.env.NATIV_ROLE;
const call = (command, agent_type) => ({
  tool_name: 'Bash', tool_input: { command }, ...(agent_type ? { agent_type } : {}),
});
const kind = (p) => staticGuard(p)?.kind ?? 'none';
const architectDenied = (command, role) => evaluateHookPayload(call(command, role)).output !== null;

// person-only command: help passes, real use is refused
for (const flag of ['--help', '-h']) {
  assert.notEqual(kind(call(`nativ plan approve ${flag}`)), 'deny', `pm approve ${flag}`);
  assert.notEqual(kind(call(`nativ plan approve ${flag}`, 'worker')), 'deny', `worker ${flag}`);
}
assert.equal(kind(call('nativ plan approve m1')), 'deny');
assert.equal(kind(call('nativ plan approve --help m1')), 'deny');
assert.equal(kind(call('nativ plan approve --yes')), 'deny');

// architect-only command: help passes, real use is refused
for (const flag of ['--help', '-h']) {
  assert.equal(architectDenied(`nativ plan edit ${flag}`), false, `pm edit ${flag}`);
  assert.equal(architectDenied(`nativ plan edit ${flag}`, 'worker'), false, `worker ${flag}`);
}
assert.equal(architectDenied('nativ plan edit task-1', 'worker'), true);
assert.equal(architectDenied('nativ plan edit --help task-1', 'worker'), true);
assert.equal(architectDenied('nativ plan edit'), true);
console.log('help-allowed ok');
