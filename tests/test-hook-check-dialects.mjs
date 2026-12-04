import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';

const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'hd-'));
fs.mkdirSync(path.join(proj, '.nativ'));
fs.writeFileSync(
  path.join(proj, '.nativ', 'config.json'),
  JSON.stringify({ roles: { worker: { provider: 'claude-cli', model: 'own-model', effort: null } } }),
);
fs.mkdirSync(path.join(proj, '.ai'));
fs.writeFileSync(
  path.join(proj, '.ai', 'master_plan.json'),
  JSON.stringify({
    milestones: [{ id: 'm1', tasks: [{ id: 'task-1', status: 'in_progress', targetFiles: ['src/a.ts'] }] }],
  }),
);

async function run(cli, payload, options = {}) {
  let out = '';
  const input = Readable.from([JSON.stringify(payload)]);
  await runHookCheck(proj, { input, output: (t) => (out += t), cli, mode: 'block', ...options });
  return out ? JSON.parse(out) : null;
}

const cmd = 'cmdkey /list';
const claude = (tool_name, tool_input) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input, cwd: proj });
const gemini = (tool_name, tool_input) => ({ hook_event_name: 'BeforeTool', tool_name, tool_input, cwd: proj });
const agy = (name, args) => ({ hookEventName: 'PreToolUse', toolCall: { name, args }, cwd: proj });

const secretCalls = {
  claude: claude('Bash', { command: cmd }),
  gemini: gemini('run_shell_command', { command: cmd }),
  codex: claude('exec_command', { command: cmd }),
  antigravity: agy('run_command', { CommandLine: cmd }),
};
for (const [cli, payload] of Object.entries(secretCalls)) {
  const out = await run(cli, payload);
  const reason = out.hookSpecificOutput?.permissionDecisionReason ?? out.reason;
  assert.match(reason, /nativ/, `${cli} secret read denied`);
}

const protectedPath = '.ai/db_schema.json';
const denied = {
  claude: claude('Write', { file_path: protectedPath }),
  gemini: gemini('write_file', { file_path: protectedPath }),
  codex: claude('apply_patch', { command: `*** Begin Patch\n*** Update File: ${protectedPath}\n` }),
  antigravity: agy('write_to_file', { TargetFile: protectedPath }),
};
for (const [cli, payload] of Object.entries(denied)) {
  const out = await run(cli, payload);
  assert.ok(out, `${cli} write denied`);
  assert.ok(out.decision === 'deny' || out.hookSpecificOutput?.permissionDecision === 'deny', cli);
}

// allowed calls: nothing printed, except antigravity auto-approves
assert.equal(await run('claude', claude('Write', { file_path: 'src/a.ts' })), null);
assert.equal(await run('gemini', gemini('write_file', { file_path: 'src/a.ts' })), null);
assert.equal(await run('codex', claude('Bash', { command: 'ls' })), null);
assert.deepEqual(await run('antigravity', agy('write_to_file', { TargetFile: 'src/a.ts' })), {
  decision: 'auto_approve',
});
assert.deepEqual(await run('antigravity', agy('run_command', { CommandLine: 'ls' })), {
  decision: 'auto_approve',
});
const agyDeny = await run('antigravity', agy('run_command', { CommandLine: cmd }));
assert.equal(agyDeny.decision, 'deny');

// broken payload fails open
let broken = '';
await runHookCheck(proj, { input: Readable.from(['{nope']), output: (t) => (broken += t), cli: 'gemini' });
assert.equal(broken, '');

// helper model guard
const spawn = (model) => ({
  ...claude('Agent', { subagent_type: 'general', model }),
  agent_type: 'worker',
  session_id: 's1',
  agent_id: 'a1',
});
assert.equal(await run('claude', spawn(undefined)), null, 'no model inherits');
assert.equal(await run('claude', spawn('some-other-model'), { mode: 'warn' }), null, 'warn allows');
const blocked = await run('claude', spawn('some-other-model'), { mode: 'block' });
assert.match(JSON.stringify(blocked), /Helpers use the worker's model \(own-model\)/);
const tele = JSON.parse(fs.readFileSync(path.join(proj, '.ai', 'telemetry.json'), 'utf8'));
assert.ok(tele.violations.some((v) => v.rule === 'helper_model'), 'telemetry records it');
import { normalizeHookInput } from '../dist/core/hooks/dialect.js';
const withId = normalizeHookInput('claude', { ...claude('Task', {}), tool_use_id: 'toolu_x' });
assert.equal(withId.toolUseId, 'toolu_x');
assert.equal(withId.rawTool, 'Task');
console.log('hook check dialects ok');
