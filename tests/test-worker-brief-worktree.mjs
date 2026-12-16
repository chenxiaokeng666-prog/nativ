import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(repoRoot, 'dist', rel)).href);
const { workerBrief } = await load('runner/worker-brief.js');
const { resolveState, worktreeDirFor } = await load('modules/state/index.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-brief-'));
const git = (cmd) => execSync(cmd, { cwd: root, stdio: 'ignore' });
let dir = null;

try {
  git('git init');
  git('git config user.name t && git config user.email t@t.dev');
  fs.mkdirSync(path.join(root, '.ai'));
  fs.writeFileSync(path.join(root, 'README.md'), 'x\n');
  git('git add README.md && git commit -m init');

  const none = await workerBrief(root, 'task-64');
  assert.equal(none.worktree, null, 'no folder: no worktree');
  assert.ok(none.rules.length > 0);

  // Same shape as `nativ worktree create`: branch agent/task-<id> in the task folder.
  dir = worktreeDirFor(resolveState(root), 'task-64');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  git(`git worktree add "${dir}" -b agent/task-task-64`);

  const found = await workerBrief(root, 'task-64');
  assert.equal(found.worktree, dir, 'folder found for an id that starts with task-');
  assert.ok(found.rules.some((r) => r.includes('work only inside it')));

  const other = await workerBrief(root, 'task-65');
  assert.equal(other.worktree, null, 'other task has none');
  console.log('worker brief worktree: ok');
} finally {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
}
