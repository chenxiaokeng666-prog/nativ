import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-outside-')));
const home = path.join(tmp, 'home');
fs.mkdirSync(home);
process.env.NATIV_HOME = home;
const { resolveState, ensureProjectId, registerProject, worktreeDirFor, taskOfWorktree } =
  await import('../src/modules/state/index.ts');
const { worktreeCreate, worktreeRemove } = await import('../src/runner/worktree-actions.ts');
const { mergeAgentWorktree } = await import('../src/core/worktree-merge.ts');

const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe', encoding: 'utf8' });
const cfg = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
git(repo, 'init', '-q');
fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
git(repo, 'add', '.');
git(repo, ...cfg, 'commit', '-qm', 'first');

try {
  const id = ensureProjectId(repo);
  registerProject(home, id, repo);
  const loc = resolveState(repo, { home });
  assert.equal(loc.mode, 'external');

  const dir = worktreeDirFor(loc, 'x1');
  assert.equal(dir, path.join(home, 'worktrees', id, 'task-x1'));
  assert.equal(taskOfWorktree(loc, path.join(dir, 'src', 'f.ts')), 'x1');
  assert.equal(taskOfWorktree(loc, dir), 'x1');
  assert.equal(taskOfWorktree(loc, path.join(repo, 'src')), null);
  assert.equal(taskOfWorktree(loc, loc.worktreesDir), null);

  const created = await worktreeCreate('x1', repo, { json: true });
  assert.equal(created.failed, false);
  assert.equal(created.result.worktreeDir, dir);
  assert.ok(fs.existsSync(path.join(dir, '.git')));
  assert.ok(!fs.existsSync(path.join(dir, '.ai')), 'no .ai junction in external mode');
  assert.ok(!fs.existsSync(path.join(repo, '.worktrees')));
  assert.equal(resolveState(dir, { home }).stateDir, loc.stateDir);

  fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
  const merged = mergeAgentWorktree(repo, 'x1');
  assert.equal(merged.merged, true);
  assert.ok(!fs.existsSync(dir));
  assert.ok(fs.existsSync(path.join(repo, 'b.txt')));

  await worktreeCreate('x2', repo, { json: true });
  const dir2 = worktreeDirFor(loc, 'x2');
  assert.ok(fs.existsSync(dir2));
  const removed = await worktreeRemove('x2', repo, { json: true });
  assert.equal(removed.failed, false);
  assert.ok(!fs.existsSync(dir2));

  // Legacy layout: same helpers, in-tree .worktrees.
  const legacy = path.join(tmp, 'legacy');
  fs.mkdirSync(path.join(legacy, '.ai'), { recursive: true });
  git(legacy, 'init', '-q');
  const lloc = resolveState(legacy, { home });
  const ldir = worktreeDirFor(lloc, 'y');
  assert.equal(ldir, path.join(lloc.projectRoot, '.worktrees', 'task-y'));
  assert.equal(taskOfWorktree(lloc, path.join(ldir, 'a')), 'y');
  console.log('worktree outside: ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
