import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';
import { agentModelAlias } from '../dist/core/hooks/delegation-guard.js';

// Claude model ids map to the family alias the Agent tool takes; other vendors' models do not.
assert.equal(agentModelAlias('claude-sonnet-5-5'), 'sonnet');
assert.equal(agentModelAlias('sonnet'), 'sonnet');
assert.equal(agentModelAlias('claude-3-5-haiku-20241022'), 'haiku');
assert.equal(agentModelAlias('us.anthropic.claude-opus-5-5-v1:0'), 'opus');
assert.equal(agentModelAlias('gpt-5.5'), null);
assert.equal(agentModelAlias(null), null);

const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'model-inject-'));
fs.mkdirSync(path.join(proj, '.nativ'));
fs.mkdirSync(path.join(proj, '.ai'));
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: 'true', ...extra,
});
const plan = { milestones: [{ id: 'm1', title: 'm', tasks: [
  task('task-1'),
  task('task-2', { assignedSubagent: 'documenter' }),
] }] };
fs.writeFileSync(path.join(proj, '.ai', 'master_plan.json'), JSON.stringify(plan));
fs.writeFileSync(path.join(proj, '.nativ', 'config.json'), JSON.stringify({
  enforcement: 'warn',
  roles: {
    worker: { provider: 'claude-cli', model: 'claude-sonnet-5-5' },
    architect: { provider: 'claude-cli', model: 'opus' },
    verifier: { provider: 'codex-cli', model: 'gpt-5.5' },
  },
}));

async function spawn(input, { cli = 'claude', mode } = {}) {
  let out = '';
  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: input, cwd: proj, session_id: 's',
  };
  const stream = Readable.from([JSON.stringify(payload)]);
  await runHookCheck(proj, { input: stream, output: (t) => (out += t), cli, mode, env: {} });
  return out ? JSON.parse(out) : null;
}
const decision = (r) => r?.hookSpecificOutput?.permissionDecision;
const updated = (r) => r?.hookSpecificOutput?.updatedInput;

try {
  // A worker brief without a model gets the worker's model as the Agent alias; every other field is kept.
  const brief = {
    subagent_type: 'nativ:worker', description: 'impl', prompt: 'Implement task-1.', run_in_background: false,
  };
  let r = await spawn(brief);
  assert.equal(decision(r), 'allow');
  assert.deepEqual(updated(r), { ...brief, model: 'sonnet' });

  // The alias of the configured model passes as given; another model is still refused, naming the alias.
  assert.equal(await spawn({ ...brief, model: 'sonnet' }), null);
  r = await spawn({ ...brief, model: 'opus' });
  assert.equal(decision(r), 'deny');
  assert.match(r.hookSpecificOutput.permissionDecisionReason, /Use model "sonnet" for task-1/);

  // An id role gets its own role's model.
  r = await spawn({ subagent_type: 'architect', prompt: 'esc-1' });
  assert.deepEqual(updated(r), { subagent_type: 'architect', prompt: 'esc-1', model: 'opus' });

  // Left alone: no model set, a non-Claude model, a free-text helper, another CLI, enforcement off.
  assert.equal(await spawn({ subagent_type: 'documenter', prompt: 'Implement task-2.' }), null);
  assert.equal(await spawn({ subagent_type: 'verifier', prompt: 'm1' }), null);
  assert.equal(await spawn({ subagent_type: 'Explore', prompt: 'Find the login code' }), null);
  assert.equal(await spawn(brief, { cli: 'codex' }), null);
  assert.equal(await spawn(brief, { mode: 'off' }), null);

  // The activity log records the model the agent will really run on.
  const logs = fs.readdirSync(proj, { recursive: true }).filter((f) => /events-.*\.jsonl$/.test(String(f)));
  const events = logs.flatMap((f) => fs.readFileSync(path.join(proj, String(f)), 'utf8').split('\n').filter(Boolean));
  const spawns = events.map((line) => JSON.parse(line)).filter((e) => e.data?.spawn);
  assert.ok(spawns.some((e) => e.data.spawn.model === 'sonnet'), 'the injected model is logged');
} finally {
  fs.rmSync(proj, { recursive: true, force: true });
}

console.log('hook model inject: ok');
