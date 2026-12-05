// describeWorktrees reports the main checkout's real base branch, not a hardcoded dev.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describeWorktrees } from '../src/server/routes/worktree-routes.ts';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-base-'));
const repo = path.join(tmp, 'repo');
fs.mkdirSync(path.join(repo, '.ai'), { recursive: true });
fs.writeFileSync(path.join(repo, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [] }));
git(repo, 'init', '-b', 'main');
git(repo, 'config', 'user.email', 't@example.com');
git(repo, 'config', 'user.name', 't');
git(repo, 'add', '.');
git(repo, 'commit', '-m', 'init');

const wtPath = path.join(repo, '.worktrees', 'task-t1');
git(repo, 'worktree', 'add', '-b', 'agent/task-t1', wtPath);
for (const n of ['a', 'b']) {
  fs.writeFileSync(path.join(wtPath, `${n}.txt`), n);
  git(wtPath, 'add', '.');
  git(wtPath, 'commit', '-m', n);
}

try {
  const found = (list) => list.find((w) => w.taskId === 't1');
  const wt = found(await describeWorktrees(repo));
  assert.equal(wt.baseBranch, 'main');
  assert.equal(wt.aheadOfDev, 2);
  assert.equal(wt.gitError, null);

  git(repo, 'checkout', '--detach');
  const detached = found(await describeWorktrees(repo));
  assert.equal(detached.baseBranch, 'detached HEAD');
  assert.equal(detached.aheadOfDev, 0);
  assert.match(detached.gitError, /detached HEAD/);
  console.log('ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
