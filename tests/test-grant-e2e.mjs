// A PM-only command goes from the real hook payload to the command with quoted arguments.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runEscalationSettle } from '../dist/commands/escalation.js';
import { runHookCheck } from '../dist/commands/hook.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'grant-e2e-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const escFile = path.join(root, '.ai', 'escalation.json');
const ids = ['esc-1', 'esc-2', 'esc-3', 'esc-4'];
const esc = (id) => ({
  id, taskId: 't1', type: 'schema_flaw', summary: 's', status: 'pending_review', stage: 'pm',
});
fs.writeFileSync(escFile, JSON.stringify({ version: '1', projectName: 'd', escalations: ids.map(esc) }));
const stage = (id) => JSON.parse(fs.readFileSync(escFile, 'utf8')).escalations.find((e) => e.id === id).stage;
const key = () => 'e2e-key';
const grantDir = path.join(root, '.nativ', 'grants');

async function hook(command, extra = {}) {
  let out = '';
  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: root,
    session_id: 's1', ...extra,
  };
  await runHookCheck(root, {
    input: Readable.from([JSON.stringify(payload)]), output: (t) => (out += t),
    cli: 'claude', mode: 'block', env: {}, grantKey: key,
  });
  return out ? JSON.parse(out) : null;
}
const denied = (r) => r?.hookSpecificOutput?.permissionDecision === 'deny';

async function settle(id, notes, command) {
  assert.equal(await hook(command), null, 'hook allows');
  const saved = process.argv;
  process.argv = ['node', 'nativ', 'escalation', 'settle', id, '--to', 'architect', '--notes', notes];
  process.exitCode = 0;
  await runEscalationSettle(id, root, { to: 'architect', notes, keyProvider: key });
  process.argv = saved;
  assert.equal(process.exitCode, 0, `settle ${id} succeeds`);
}

const base = (id) => `nativ escalation settle ${id} --to architect --notes`;
await settle('esc-1', 'two words', `${base('esc-1')} "two words"`);
assert.equal(stage('esc-1'), 'architect');
await settle('esc-2', 'it is  fine', `${base('esc-2')} 'it is  fine'`);
assert.equal(stage('esc-2'), 'architect');
await settle('esc-3', 'say "hi"  now', `${base('esc-3')} "say \\"hi\\"  now"`);
assert.equal(stage('esc-3'), 'architect');

// the grant is single use
process.argv = ['node', 'nativ', 'escalation', 'settle', 'esc-4', '--to', 'architect', '--notes', 'x'];
process.exitCode = 0;
await runEscalationSettle('esc-4', root, { to: 'architect', notes: 'x', keyProvider: key });
assert.equal(process.exitCode, 1, 'no grant, refused');
assert.equal(stage('esc-4'), 'pm');
process.exitCode = 0;

// a subagent mints nothing and is denied
fs.rmSync(grantDir, { recursive: true, force: true });
assert.ok(denied(await hook(`${base('esc-4')} "x"`, { agent_type: 'worker' })));
assert.ok(!fs.existsSync(grantDir) || fs.readdirSync(grantDir).length === 0);

// a compound command is denied with a reason
const compound = await hook(`cd x && ${base('esc-4')} "x"`);
assert.ok(denied(compound), 'compound denied');
assert.match(compound.hookSpecificOutput.permissionDecisionReason, /on its own/);

fs.rmSync(root, { recursive: true, force: true });
console.log('grant-e2e: ok');
