import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(root, 'bin', 'cli.js');
const HEADLESS = { ...process.env, CI: '', GITHUB_ACTIONS: '', NATIV_CI_OVERRIDE: '', NATIV_HEADLESS_OVERRIDE: '' };
const dirs = [];

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: '', ...extra,
});

function project(milestones) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-next-empty-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    version: '1.0.0', projectName: 'empty', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: milestones[0]?.id ?? '', milestones,
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

const next = (dir, ...flags) =>
  spawnSync(process.execPath, [CLI, 'task', 'next', ...flags, dir], {
    cwd: dir, encoding: 'utf8', timeout: 60_000, env: HEADLESS,
  });
const ms = (tasks, status = 'in_progress') => [{ id: 'm1', name: 'One', status, tasks }];

try {
  // Empty plan: exit 0, NO_TASKS with next steps, in JSON and text.
  for (const milestones of [[], ms([])]) {
    const dir = project(milestones);
    const j = next(dir, '--json');
    assert.equal(j.status, 0);
    const out = JSON.parse(j.stdout);
    assert.equal(out.ready, false);
    assert.equal(out.reason, 'NO_TASKS');
    assert.equal(out.next.length, 2);
    assert.equal(out.next[0], 'nativ task quick "<goal>" --files "<glob>" --check "<command>"');
    assert.match(out.next[1], /^nativ task add/);
    const t = next(dir);
    assert.equal(t.status, 0);
    assert.match(t.stdout, /nativ task quick/);
    assert.match(t.stdout, /nativ task add/);
  }

  // Everything completed keeps its own answer, not NO_TASKS.
  const done = project(ms([task('t1', { status: 'completed' })], 'completed'));
  const doneOut = next(done, '--json');
  assert.equal(doneOut.status, 0);
  assert.equal(JSON.parse(doneOut.stdout).status, 'all_milestones_completed');
  assert.doesNotMatch(next(done).stdout, /No tasks yet/);

  // Blocked and waiting keep their own answers.
  const blocked = project(ms([task('t1', { status: 'blocked' })]));
  assert.equal(JSON.parse(next(blocked, '--json').stdout).status, 'milestone_blocked');
  const waiting = project(ms([task('t1', { dependencies: ['t2'] }), task('t2', { dependencies: ['t1'] })]));
  assert.equal(JSON.parse(next(waiting, '--json').stdout).status, 'waiting_dependencies');

  // A ready task still prints as ready.
  const ready = project(ms([task('t1')]));
  assert.equal(JSON.parse(next(ready, '--json').stdout).status, 'ready');
  console.log('✔ task next with nothing to do');
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
