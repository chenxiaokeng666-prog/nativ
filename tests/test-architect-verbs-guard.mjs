import assert from 'node:assert/strict';
import { evaluateHookPayload } from '../dist/core/enforcement.js';

delete process.env.NATIV_ROLE;
const run = (command, agent_type, mode) =>
  evaluateHookPayload({ tool_name: 'Bash', tool_input: { command }, agent_type }, { mode }).output;
const denied = (o) => o?.hookSpecificOutput?.permissionDecision === 'deny';

for (const mode of ['off', 'warn', 'block']) {
  assert.ok(denied(run('nativ plan edit x', 'worker', mode)), mode);
  assert.ok(denied(run('nativ escalation resolve 3', undefined, mode)), mode);
}
const bypasses = [
  'NATIV_ROLE=architect nativ plan edit',
  'node bin/cli.js plan edit',
  'node dist/cli.js escalation resolve 1',
  'echo hi && nativ plan edit',
  'ls; nativ escalation resolve 2',
  'cat x | nativ plan edit',
  'FOO=1 BAR=2 nativ plan edit',
];
for (const c of bypasses) assert.ok(denied(run(c, 'worker')), c);
const msg = run('nativ plan edit', 'worker').hookSpecificOutput.permissionDecisionReason;
assert.match(msg, /nativ plan propose/);

for (const t of ['architect', 'nativ:architect']) assert.equal(run('nativ plan edit', t), null);
assert.equal(run('NATIV_ROLE=architect nativ plan edit', 'nativ:worker') !== null, true);
process.env.NATIV_ROLE = 'architect';
assert.equal(run('nativ plan edit'), null);
assert.ok(denied(run('nativ plan edit', 'worker')));
delete process.env.NATIV_ROLE;

for (const c of ['nativ plan propose', 'nativ task next', 'ls -la', 'echo nativ plan edit', 'git status']) {
  assert.equal(run(c, 'worker'), null, c);
}
console.log('architect verbs guard ok');
