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
  'nativ --json plan edit',
  'nativ -C . escalation resolve 1',
  'env FOO=x nativ plan edit',
  'env nativ plan edit',
  'npx nativ plan edit',
  'npx -y nativ escalation resolve 1',
  '(nativ plan edit)',
  'echo $(nativ plan edit)',
  'echo `nativ escalation resolve 1`',
  'C:\\x\\nativ.exe plan edit',
  'C:\\x\\nativ.cmd escalation resolve 1',
  'node C:\\x\\dist\\cli.js plan edit',
  "bash -c 'nativ plan edit'",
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

for (const c of ['nativ plan propose', 'nativ task next', 'ls -la', 'echo nativ plan edit', 'git status',
  'git commit -m "plan edit notes"', 'echo plan edit']) {
  assert.equal(run(c, 'worker'), null, c);
}

// PowerShell tool: same rules, plus its own call syntax.
const ps = (command, agent_type) =>
  evaluateHookPayload({ tool_name: 'PowerShell', tool_input: { command }, agent_type }).output;
const psForms = [
  'nativ plan edit',
  '& nativ plan edit',
  '& "C:\\x\\nativ.cmd" escalation resolve 1',
  "& 'C:\\x\\nativ.ps1' plan edit",
  "& 'C:\\Program Files\\nativ\\nativ.cmd' plan edit",
  'cd x; & nativ escalation resolve 1',
  'nativ `\n plan edit',
  'powershell -Command "nativ plan edit"',
  'pwsh -c "nativ plan edit"',
  'cmd /c nativ plan edit',
];
for (const c of psForms) assert.ok(denied(ps(c, 'worker')), c);
assert.equal(ps('nativ plan edit', 'architect'), null);
for (const c of ['nativ plan propose', 'Write-Host plan edit', 'Get-ChildItem']) assert.equal(ps(c, 'worker'), null, c);
console.log('architect verbs guard ok');
