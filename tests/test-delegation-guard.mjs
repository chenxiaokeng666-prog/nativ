import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';
import { PRE_TOOL_USE_MATCHER } from '../dist/core/setup/types.js';

const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'deleg-'));
fs.mkdirSync(path.join(proj, '.nativ'));
fs.mkdirSync(path.join(proj, '.ai'));
const task = (id, status, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status, verificationCommand: 'true', ...extra,
});
const plan = { milestones: [{ id: 'm1', title: 'm', tasks: [
  task('task-1', 'pending'),
  task('task-2', 'completed'),
  task('task-3', 'in_progress', { claimedBy: 'worker-a' }),
  task('task-4', 'pending', { assignedSubagent: 'documenter' }),
] }] };
fs.writeFileSync(path.join(proj, '.ai', 'master_plan.json'), JSON.stringify(plan));

async function spawn(input, env = {}) {
  let out = '';
  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: input, cwd: proj, session_id: 's',
  };
  const stream = Readable.from([JSON.stringify(payload)]);
  await runHookCheck(proj, { input: stream, output: (t) => (out += t), cli: 'claude', mode: 'block', env });
  return out ? JSON.parse(out) : null;
}
const denied = (r) => r?.hookSpecificOutput?.permissionDecision === 'deny';
const worker = (prompt, extra = {}) => ({ subagent_type: 'backend', prompt, ...extra });

// free-form brief denied
assert.ok(denied(await spawn(worker('Please build the login page and tell me when done'))), 'free-form brief denied');
assert.ok(denied(await spawn(worker('Implement task-1. Also refactor.'))), 'extra text denied');
assert.ok(!denied(await spawn(worker('Implement task-1.'))), 'exact brief allowed');

// task state
assert.ok(denied(await spawn(worker('Implement task-2.'))), 'completed task denied');
assert.ok(denied(await spawn(worker('Implement task-99.'))), 'unknown task denied');
assert.ok(denied(await spawn(worker('Implement task-3.'), { NATIV_AGENT_ID: 'worker-b' })), 'other claim denied');
assert.ok(!denied(await spawn(worker('Implement task-3.'), { NATIV_AGENT_ID: 'worker-a' })), 'own claim allowed');

// subagent type
assert.ok(denied(await spawn({ subagent_type: 'frontend', prompt: 'Implement task-1.' })), 'wrong type denied');
assert.ok(!denied(await spawn({ subagent_type: 'documenter', prompt: 'Implement task-4.' })), 'right type allowed');

// model: no recommendation means the model must be absent or equal
assert.ok(denied(await spawn(worker('Implement task-1.', { model: 'bogus-model-x' }))), 'wrong model denied');

// other roles take an id
const role = (type, prompt) => spawn({ subagent_type: type, prompt });
assert.ok(!denied(await role('verifier', 'm1')), 'milestone id allowed');
assert.ok(!denied(await role('architect', 'task-1')), 'task id allowed');
assert.ok(!denied(await role('architect', 'esc-12')), 'escalation id allowed');
assert.ok(denied(await role('verifier', 'Check everything and report back')), 'free text denied');

// matcher
for (const tool of ['Agent', 'Task']) {
  assert.ok(PRE_TOOL_USE_MATCHER.split('|').includes(tool), `matcher has ${tool}`);
}
console.log('delegation guard ok');
