// task next brief: the worker's worktree path (when one exists) and the standing rules.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { workerBrief, WORKER_RULES } from '../dist/commands/task/task-worker-brief.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'task-wt-'));
const git = (cmd) => execSync(cmd, { cwd: tmp, stdio: 'ignore' });

try {
  git('git init');
  git('git config user.name t');
  git('git config user.email t@t.dev');
  fs.writeFileSync(path.join(tmp, 'a.txt'), 'a');
  git('git add . && git commit -m init');

  const none = await workerBrief(tmp, 'task-5');
  assert.equal(none.worktree, null);
  assert.deepEqual(none.rules, WORKER_RULES);
  assert.ok(WORKER_RULES.length > 0);

  const wt = path.join(tmp, '.worktrees', 'task-task-5');
  git(`git worktree add -b agent/task-task-5 "${wt}"`);
  const found = await workerBrief(tmp, 'task-5');
  assert.equal(path.resolve(found.worktree), path.resolve(wt));

  const other = await workerBrief(tmp, 'task-6');
  assert.equal(other.worktree, null);
  console.log('test-task-next-worktree passed');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
