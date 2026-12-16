import './helpers/test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (p) => pathToFileURL(path.join(repoRoot, 'dist', p)).href;
const { startCheckout } = await import(dist('commands/task/task-lifecycle.js'));
const { worktreeTaskId, worktreeTaskFromPath } = await import(dist('core/enforcement.js'));
const { resolveGitHead } = await import(dist('governor/test-integrity.js'));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

test('start commit is the worktree HEAD when a worktree exists', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-start-')));
  git(root, 'init', '-q');
  fs.mkdirSync(path.join(root, '.ai'));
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

test('start snapshot hashes dirty files, keeps the first, clears with the baseline', async () => {
  const { snapshotDirtyFiles } = await import(dist('app/task-change-check.js'));
  const { CircuitBreaker } = await import(dist('governor/circuit-breaker.js'));
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-snap-')));
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 't@t.t');
  git(root, 'config', 'user.name', 't');
  fs.mkdirSync(path.join(root, '.ai'));
  fs.writeFileSync(path.join(root, 'a.txt'), 'a');
  fs.writeFileSync(path.join(root, 'b.txt'), 'b');
  git(root, 'add', 'a.txt', 'b.txt');
  git(root, 'commit', '-qm', 'one');
  fs.writeFileSync(path.join(root, 'a.txt'), 'a2');
  fs.writeFileSync(path.join(root, 'new.txt'), 'n');
  const first = await snapshotDirtyFiles(root, root);
  assert.deepEqual(Object.keys(first).sort(), ['a.txt', 'new.txt']);
  CircuitBreaker.recordStartSnapshot(root, 'task-1', first);
  fs.writeFileSync(path.join(root, 'b.txt'), 'b2');
  CircuitBreaker.recordStartSnapshot(root, 'task-1', await snapshotDirtyFiles(root, root));
  assert.deepEqual(CircuitBreaker.getStartSnapshot(root, 'task-1'), first);
  CircuitBreaker.clearBaseline(root, 'task-1');
  assert.equal(CircuitBreaker.getStartSnapshot(root, 'task-1'), null);
});

test('worktree task is found from cwd or a written path', () => {
  const root = path.resolve('/proj');
  const wt = path.join(root, '.worktrees', 'task-task-9');
  assert.equal(worktreeTaskId(wt, wt), 'task-9');
  assert.equal(worktreeTaskId(root, path.join(wt, 'src')), 'task-9');
  assert.equal(worktreeTaskFromPath(path.join(wt, 'src', 'x.ts')), 'task-9');
  assert.equal(worktreeTaskFromPath(path.join(root, 'src', 'x.ts')), null);
});
