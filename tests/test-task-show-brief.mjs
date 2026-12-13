// task show --json adds the worktree path (or null) and the worker rules.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeTmpRoot } from './helpers/tmp-root.mjs';
import { execFileSync } from 'node:child_process';
import { runTaskShow } from '../dist/commands/task/task-show.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = makeTmpRoot('show-brief-');
const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString();
git('init', '-q');
git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'first');
fs.mkdirSync(path.join(root, '.ai'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true',
});
const plan = {
  version: '1.0.0', projectName: 'q', lastUpdated: '', overallStatus: 'in_progress',
  activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task('has'), task('none')] }],
};
fs.writeFileSync(statePath(resolveState(root), 'plan'), JSON.stringify(plan));
const wt = path.join(root, '.worktrees', 'task-has');
git('worktree', 'add', '-q', wt, '-b', 'agent/task-has');

async function show(id) {
  const lines = [];
  const original = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  try {
    await runTaskShow(id, root, { json: true });
  } finally {
    console.log = original;
  }
  return JSON.parse(lines.join('\n'));
}

try {
  const has = await show('has');
  assert.equal(path.resolve(has.worktree).toLowerCase(), path.resolve(wt).toLowerCase());
  assert.ok(Array.isArray(has.rules) && has.rules.length > 0);
  const none = await show('none');
  assert.equal(none.worktree, null);
  assert.ok(none.rules.length > 0);
  console.log('test-task-show-brief passed');
} finally {
  git('worktree', 'remove', '--force', wt);
  fs.rmSync(root, { recursive: true, force: true });
}
