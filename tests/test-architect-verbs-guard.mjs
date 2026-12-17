import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateHookPayload } from '../dist/core/enforcement.js';

// Empty state so the hook ignores this machine's live tasks and worktrees.
const emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-verbs-guard-'));
process.env.HOME = emptyHome;
process.env.XDG_DATA_HOME = emptyHome;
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

// PowerShell wrappers: flags before -Command, Invoke-Expression, Start-Process.
const wrapped = [
  'powershell -NoProfile -Command "nativ plan edit"',
  "pwsh -NoProfile -c 'nativ escalation resolve 1'",
  'POWERSHELL.EXE -ExecutionPolicy Bypass -Command "nativ plan edit"',
  'pwsh.exe -NoLogo -NonInteractive -ExecutionPolicy Bypass -c "nativ plan edit"',
  "& 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -NoProfile -Command \"nativ plan edit\"",
  'C:\\Program\\pwsh.exe -NoProfile -Command nativ escalation resolve 2',
  "iex 'nativ plan edit'",
  'IEX "nativ escalation resolve 1"',
  "Invoke-Expression 'nativ plan edit'",
  'invoke-expression "nativ plan edit"',
  'Start-Process nativ -ArgumentList "plan edit"',
  "start-process -FilePath nativ -ArgumentList 'plan','edit'",
  'Start-Process -FilePath "nativ" -ArgumentList "escalation","resolve","1"',
  'SAPS nativ plan,edit',
  "start nativ.cmd -ArgumentList 'escalation resolve 1' -Wait",
  'Start-Process -Wait -FilePath C:\\x\\nativ.exe -ArgumentList plan,edit',
  'Invoke-Expression -Command "nativ plan edit"',
  'powershell -NoProfile -Com "nativ plan edit"',
  'Start-Process nativ "plan edit"',
  'Start-Process powershell -ArgumentList "-NoProfile","-Command","nativ plan edit"',
  'Start-Process -WindowStyle Hidden -FilePath nativ -ArgumentList "-C . plan edit"',
];
const harmless = [
  'powershell -NoProfile -Command "nativ plan propose"',
  'pwsh -ExecutionPolicy Bypass -c "Get-ChildItem"',
  "iex 'nativ task next'",
  "Invoke-Expression 'Write-Host plan edit'",
  'Start-Process nativ -ArgumentList "task next"',
  'Start-Process notepad -ArgumentList "plan edit"',
  'saps notepad',
  'powershell -NoProfile Get-Date',
];
const data = [
  'nativ task add "document the plan edit verb"',
  'git commit -m "powershell -Command nativ plan edit"',
  'grep -rn "plan edit" src',
  'rg "escalation resolve" docs',
  'echo "Start-Process nativ -ArgumentList plan,edit"',
  "Write-Host 'iex nativ plan edit'",
];
for (const c of wrapped) {
  assert.ok(denied(ps(c, 'worker')), c);
  assert.ok(denied(ps(c, 'nativ:worker')), c);
  assert.ok(denied(ps(c, undefined)), c);
  assert.ok(denied(run(c, 'worker')), c);
  assert.equal(ps(c, 'architect'), null, c);
  assert.equal(ps(c, 'nativ:architect'), null, c);
}
for (const c of [...harmless, ...data]) assert.equal(ps(c, 'worker'), null, c);

// Wrappers without -Command, script blocks, @( ), and other flags for cmd and bash.
const moreDeny = [
  'powershell nativ plan edit x',
  'powershell "nativ plan edit x"',
  'powershell -NoProfile nativ plan edit x',
  'powershell -NoProfile -ExecutionPolicy Bypass "nativ escalation resolve 1"',
  'powershell.exe -NoLogo -NonInteractive -Command "nativ plan edit x"',
  'pwsh -nop -c "cd x; nativ plan edit"',
  'powershell -Command "& { nativ plan edit x }"',
  'powershell -Command "& nativ plan edit x"',
  'iex "nativ plan edit x"',
  '"nativ plan edit x" | iex',
  'Start-Process nativ -ArgumentList "plan edit x" -Wait',
  'Start-Process -FilePath nativ -ArgumentList @("plan","edit","x")',
  'Start-Process nativ.cmd -Args plan,edit',
  'start nativ plan edit',
  'cmd /c start nativ plan edit',
  'cmd.exe /d /c "nativ plan edit"',
  'bash -lc "nativ plan edit"',
];
const moreAllow = [
  'powershell -NoProfile -Command "nativ task next"',
  'powershell -File build.ps1 -Config x',
  'Start-Process nativ -ArgumentList "studio"',
  'start chrome http://localhost',
  'npm start',
  'git commit -m "Deny powershell -c nativ plan edit"',
  'nativ task add "x" --description "Start-Process nativ plan edit passes"',
  'nativ plan propose task-1 --reason "nativ plan edit is for the architect"',
];
for (const c of moreDeny) {
  assert.ok(denied(ps(c, 'worker')), c);
  assert.ok(denied(run(c, 'worker')), c);
  assert.ok(denied(run(c, 'nativ:worker')), c);
  assert.equal(ps(c, 'architect'), null, c);
  assert.equal(run(c, 'architect'), null, c);
}
for (const c of moreAllow) {
  assert.equal(ps(c, 'worker'), null, c);
  assert.equal(run(c, 'worker'), null, c);
}

// Long input stays fast (linear matching).
const long = 'powershell -NoProfile '.repeat(5000) + '-Command ' + 'iex '.repeat(5000) + '"x"';
const start = Date.now();
ps(long, 'worker');
ps(`Start-Process ${'a,'.repeat(50000)} nativ`, 'worker');
ps(`${'-c '.repeat(30000)} plan`, 'worker');
// Guards against non-linear regex backtracking (minutes); 10 s leaves room for slow CI runners.
assert.ok(Date.now() - start < 10000, `slow: ${Date.now() - start}ms`);
console.log('architect verbs guard ok');

// Skill map edits: PM (no role) or architect only.
for (const mode of ['off', 'warn', 'block']) {
  assert.ok(denied(run('nativ skills map x', 'worker', mode)), mode);
  assert.ok(denied(run('nativ skills unmap x', 'worker', mode)), mode);
}
assert.equal(run('nativ skills map x', undefined), null);
assert.equal(run('nativ skills map x', 'architect'), null);
assert.equal(run('nativ skills list', 'worker'), null);
assert.ok(denied(run('env FOO=1 nativ skills map x', 'worker')));
assert.match(run('nativ skills map x', 'worker').hookSpecificOutput.permissionDecisionReason, /only the PM/);
