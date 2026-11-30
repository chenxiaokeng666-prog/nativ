import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (p) => pathToFileURL(path.join(repoRoot, 'dist', p)).href;
// dist is a build output; a clean checkout without it has nothing to import.
const built = fs.existsSync(path.join(repoRoot, 'dist', 'core', 'enforcement.js'));
const opts = { skip: built ? false : 'dist missing; run npm run build' };
const load = async (p) => (built ? import(dist(p)) : {});
const { startCheckout } = await load('commands/task/task-lifecycle.js');
const { worktreeTaskId, worktreeTaskFromPath } = await load('core/enforcement.js');
const { resolveGitHead } = await load('governor/test-integrity.js');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

test('start commit is the worktree HEAD when a worktree exists', opts, () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-start-')));
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 't@t.t');
  git(root, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(root, 'a.txt'), 'a');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'one');
  assert.equal(startCheckout(root, 'task-1'), root);
  const wt = path.join(root, '.worktrees', 'task-task-1');
  git(root, 'worktree', 'add', '-q', '-b', 'agent/t1', wt);
  fs.writeFileSync(path.join(wt, 'b.txt'), 'b');
  git(wt, 'add', '.');
  git(wt, 'commit', '-qm', 'two');
  assert.equal(startCheckout(root, 'task-1'), wt);
  assert.notEqual(resolveGitHead(startCheckout(root, 'task-1')), resolveGitHead(root));
});

test('worktree task is found from cwd or a written path', opts, () => {
  const root = path.resolve('/proj');
  const wt = path.join(root, '.worktrees', 'task-task-9');
  assert.equal(worktreeTaskId(wt, wt), 'task-9');
  assert.equal(worktreeTaskId(root, path.join(wt, 'src')), 'task-9');
  assert.equal(worktreeTaskFromPath(path.join(wt, 'src', 'x.ts')), 'task-9');
  assert.equal(worktreeTaskFromPath(path.join(root, 'src', 'x.ts')), null);
});
