// The worktree diff route accepts a branch, including one with a slash and no task.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleWorktreeDiff } from '../src/server/routes/worktree-routes.ts';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-diff-'));
const repo = path.join(tmp, 'repo');
fs.mkdirSync(path.join(repo, '.ai'), { recursive: true });
fs.writeFileSync(path.join(repo, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [] }));
git(repo, 'init', '-b', 'main');
git(repo, 'config', 'user.email', 't@example.com');
git(repo, 'config', 'user.name', 't');
git(repo, 'add', '.');
git(repo, 'commit', '-m', 'init');

const loose = path.join(repo, '.worktrees', 'loose-copy');
git(repo, 'worktree', 'add', '-b', 'agent/loose-copy', loose);
fs.writeFileSync(path.join(loose, 'loose.txt'), 'loose');
const taskWt = path.join(repo, '.worktrees', 'task-t1');
git(repo, 'worktree', 'add', '-b', 'agent/task-t1', taskWt);
fs.writeFileSync(path.join(taskWt, 'one.txt'), 'one');

const call = (query) => handleWorktreeDiff(repo, new URLSearchParams(query));
const code = async (query) => {
  try {
    await call(query);
  } catch (err) {
    return err.code ?? err.errorCode ?? err.message;
  }
  return 'no error';
};

try {
  const byBranch = await call({ branch: 'agent/loose-copy' });
  assert.equal(byBranch.taskId, null);
  assert.equal(byBranch.branch, 'agent/loose-copy');
  assert.deepEqual(byBranch.filesChanged, ['loose.txt']);

  const byTask = await call({ taskId: 't1' });
  assert.equal(byTask.taskId, 't1');
  assert.deepEqual(byTask.filesChanged, ['one.txt']);

  assert.match(await code({ branch: '../../etc' }), /WORKTREE_NOT_FOUND/);
  assert.match(await code({ branch: 'agent/missing' }), /WORKTREE_NOT_FOUND/);
  assert.match(await code({}), /VALIDATION_ERROR/);
  assert.match(await code({ taskId: 't1', branch: 'agent/loose-copy' }), /VALIDATION_ERROR/);
  console.log('ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
