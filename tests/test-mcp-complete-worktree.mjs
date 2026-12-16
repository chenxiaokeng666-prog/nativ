import './helpers/test-home.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { resolveTaskWorktree, chooseCompleteDir } = await import(
  pathToFileURL(path.join(repoRoot, 'dist', 'mcp', 'server.js')).href
);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-mcp-wt-'));
fs.mkdirSync(path.join(root, '.ai'));
const wt = path.join(root, '.worktrees', 'task-task-1');
fs.mkdirSync(wt, { recursive: true });
fs.mkdirSync(path.join(root, '.worktrees', 'task-task-2'), { recursive: true });

assert.equal(resolveTaskWorktree(root, 'task-1', wt), wt);
assert.equal(resolveTaskWorktree(root, 'task-1', '.worktrees/task-task-1'), wt);
assert.throws(() => resolveTaskWorktree(root, 'task-1', path.join(root, '.worktrees', 'task-task-2')));
assert.throws(() => resolveTaskWorktree(root, 'task-1', os.tmpdir()));
assert.throws(() => resolveTaskWorktree(root, 'task-1', '.worktrees/task-task-1/../task-task-2'));
assert.throws(() => resolveTaskWorktree(root, 'task-3', path.join(root, '.worktrees', 'task-task-3')));

const link = path.join(root, '.worktrees', 'task-task-4');
const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-mcp-out-'));
try {
  fs.symlinkSync(outside, link, 'junction');
  assert.throws(() => resolveTaskWorktree(root, 'task-4', link));
} catch (e) {
  if (e.code !== 'EPERM') throw e;
}
assert.equal(chooseCompleteDir(root, 'task-1'), wt);
assert.equal(chooseCompleteDir(root, 'task-9'), path.resolve(root));
assert.equal(chooseCompleteDir(root, 'task-1', wt), wt);
assert.throws(() => chooseCompleteDir(root, 'task-1', os.tmpdir()));
console.log('MCP complete worktree checks passed');
