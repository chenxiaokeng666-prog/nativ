// task next --task <id> returns exactly that task, or a coded refusal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTaskNext } from '../dist/commands/task/task-query.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'next-by-id-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const fresh = new Date().toISOString();
const tasks = [
  task('first'),
  task('want'),
  task('done', { status: 'completed' }),
  task('drop', { status: 'dropped' }),
  task('blk', { status: 'blocked' }),
  task('waits', { dependencies: ['first'] }),
  task('held', { status: 'in_progress', claimedBy: 'other-agent', claimedAt: fresh }),
  task('mine', { status: 'in_progress', claimedBy: 'me', claimedAt: fresh }),
];
const plan = {
  version: '1.0.0', projectName: 'q', lastUpdated: '', overallStatus: 'in_progress',
  activeMilestoneId: 'm1',
  milestones: [
    { id: 'm1', name: 'One', status: 'in_progress', tasks },
    { id: 'm2', name: 'Two', status: 'pending', tasks: [task('later')] },
  ],
};
fs.writeFileSync(statePath(resolveState(root), 'plan'), JSON.stringify(plan));
process.env.NATIV_AGENT_ID = 'me';

async function run(taskId) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  process.exitCode = 0;
  try {
    await runTaskNext(root, { json: true, task: taskId });
  } finally {
    console.log = original;
  }
  const code = process.exitCode;
  process.exitCode = 0;
  return { out: JSON.parse(lines.join('\n')), code };
}

async function refusal(id, code, pattern) {
  const r = await run(id);
  assert.equal(r.code, 1, id);
  assert.equal(r.out.status, 'refused');
  assert.equal(r.out.code, code);
  assert.match(r.out.reason, pattern);
}

try {
  const ok = await run('want');
  assert.equal(ok.out.status, 'ready');
  assert.equal(ok.out.task.id, 'want');
  assert.ok('worktree' in ok.out.task);
  assert.ok(Array.isArray(ok.out.task.rules));
  assert.equal((await run('later')).out.task.id, 'later');
  assert.equal((await run('mine')).out.task.id, 'mine');
  const after = JSON.parse(fs.readFileSync(statePath(resolveState(root), 'plan'), 'utf8'));
  assert.equal(after.activeMilestoneId, 'm1');

  await refusal('nope', 'unknown_task', /nope/);
  await refusal('done', 'task_completed', /completed/);
  await refusal('drop', 'task_dropped', /dropped/);
  await refusal('blk', 'task_blocked', /blocked/);
  await refusal('waits', 'dependencies_unfinished', /first/);
  await refusal('held', 'claimed_by_other', /other-agent/);
  console.log('test-task-next-by-id passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
