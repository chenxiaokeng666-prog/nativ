import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordTaskClaim } from '../dist/core/hooks/file-claims.js';

// `nativ hook stop` end to end through bin/cli.js, the way Claude Code calls it.
const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const dirs = [];
const finishedAt = new Date(Date.now() - 60_000).toISOString();

function project(config = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-hook-stop-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.nativ'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config));
  const task = (id, status, extra = {}) => ({
    id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [], status,
    verificationCommand: 'true', ...extra,
  });
  const plan = { milestones: [
    { id: 'm1', name: 'Done one', status: 'completed', tasks: [task('t1', 'completed', { completedAt: finishedAt })] },
    { id: 'm2', name: 'Open one', status: 'in_progress', tasks: [task('t2', 'in_progress')] },
  ] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  recordTaskClaim(dir, 't2', { session: 's1', agent: 'a1', cli: 'claude', at: new Date().toISOString() });
  return dir;
}

function stop(dir, payload, { args = ['--cli', 'claude'], env = {} } = {}) {
  const r = spawnSync(process.execPath, [cli, 'hook', 'stop', ...args], {
    input: JSON.stringify({ cwd: dir, session_id: 's1', stop_hook_active: false, ...payload }),
    encoding: 'utf8', cwd: dir, timeout: 30_000, env: { ...process.env, NATIV_RUN_ID: '', NATIV_ROLE: '', ...env },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

const subagent = { hook_event_name: 'SubagentStop', agent_id: 'a1', agent_type: 'nativ:worker' };
const main = { hook_event_name: 'Stop' };

try {
  const dir = project();

  // A worker leaving its task in progress is sent back once.
  const back = stop(dir, subagent);
  assert.equal(back.decision, 'block');
  assert.match(back.reason, /Task t2 is still in progress/);
  assert.equal(stop(dir, { ...subagent, stop_hook_active: true }), null, 'never twice in a row');
  assert.equal(stop(dir, { ...subagent, agent_id: 'a9' }), null, 'another sub-agent did not start it');

  // The project manager is sent back once for the milestone that just finished, then never again for it.
  const close = stop(dir, main);
  assert.equal(close.decision, 'block');
  assert.match(close.reason, /Milestone m1 \(Done one\) has every task done/);
  assert.equal(stop(dir, main), null, 'nudged once');
  assert.ok(fs.existsSync(path.join(dir, '.nativ', 'stop-nudges.json')));

  // Left alone: a runner's session, another role, another CLI, another event, no nativ project.
  assert.equal(stop(dir, subagent, { env: { NATIV_RUN_ID: 'run-1' } }), null);
  const fresh = project();
  assert.equal(stop(fresh, main, { env: { NATIV_ROLE: 'architect' } }), null);
  assert.equal(stop(fresh, subagent, { args: ['--cli', 'codex'] }), null);
  assert.equal(stop(fresh, { hook_event_name: 'PostToolUse', tool_name: 'Bash' }), null);
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-hook-stop-bare-'));
  dirs.push(bare);
  assert.equal(stop(bare, main), null);

  // The checks hold in warn mode too; a stored `off` reads as warn, so they cannot be switched off.
  assert.equal(stop(project({ enforcement: 'off' }), subagent).decision, 'block');

  // A broken payload lets the agent stop.
  const broken = spawnSync(process.execPath, [cli, 'hook', 'stop', '--cli', 'claude'], {
    input: '{oops', encoding: 'utf8', cwd: fresh, timeout: 30_000,
  });
  assert.equal(broken.status, 0);
  assert.equal(broken.stdout, '');
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}

console.log('hook stop: ok');
