// `task add --new-milestone` keeps an open active milestone, and `milestone activate` moves it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(repo, 'bin', 'cli.js');
const tmpBase = fs.realpathSync(os.tmpdir());
process.env.GIT_CEILING_DIRECTORIES = tmpBase;
const made = [];

const task = (id, status = 'pending') => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status, verificationCommand: 'none', notes: '',
});

function fixture(milestones, activeMilestoneId) {
  const dir = fs.mkdtempSync(path.join(tmpBase, 'nativ-activate-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    version: '1.0.0', projectName: 'fixture', overallStatus: 'in_progress',
    activeMilestoneId, lastUpdated: '2026-01-01T00:00:00.000Z', milestones,
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

function run(args, dir) {
  return spawnSync(process.execPath, [cli, ...args, dir], { cwd: dir, encoding: 'utf8' });
}

const readPlan = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'));

// An open active milestone stays active when a new milestone is added.
{
  const dir = fixture([
    { id: 'm1', name: 'One', status: 'in_progress', tasks: [task('task-01')] },
  ], 'm1');
  const res = run(['task', 'add', 'Second', '--new-milestone', 'Two', '--force'], dir);
  assert.equal(res.status, 0, res.stderr);
  const plan = readPlan(dir);
  assert.equal(plan.activeMilestoneId, 'm1');
  assert.equal(plan.milestones.length, 2);
}

// With no open active milestone, the new one takes over.
{
  const dir = fixture([
    { id: 'm1', name: 'One', status: 'completed', tasks: [task('task-01', 'completed')] },
  ], 'm1');
  const res = run(['task', 'add', 'Second', '--new-milestone', 'Two'], dir);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readPlan(dir).activeMilestoneId, 'm2');
}

// activate moves to an open milestone.
{
  const dir = fixture([
    { id: 'm1', name: 'One', status: 'in_progress', tasks: [task('task-01')] },
    { id: 'm2', name: 'Two', status: 'pending', tasks: [] },
  ], 'm1');
  const res = run(['milestone', 'activate', 'm2'], dir);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(readPlan(dir).activeMilestoneId, 'm2');
}

// activate refuses completed, archived and unknown ids and leaves the plan alone.
{
  const dir = fixture([
    { id: 'm1', name: 'One', status: 'in_progress', tasks: [task('task-01')] },
    { id: 'm2', name: 'Two', status: 'completed', tasks: [task('task-02', 'completed')] },
    {
      id: 'm3', name: 'Three', status: 'completed', tasks: [],
      archived: { archivedAt: '2026-01-01T00:00:00.000Z', file: 'x.json', taskCount: 0 },
    },
  ], 'm1');
  for (const id of ['m2', 'm3', 'm9']) {
    const res = run(['milestone', 'activate', id], dir);
    assert.equal(res.status, 1, `${id} should be refused`);
    assert.match(res.stderr, /\S/);
    assert.equal(readPlan(dir).activeMilestoneId, 'm1');
  }
}

for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
console.log('milestone activate tests passed');
