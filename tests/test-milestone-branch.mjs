#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (f) => pathToFileURL(path.join(repo, 'dist', f)).href;
const { ensureMilestoneBranch } = await import(dist('runner/milestone-branch.js'));
const { mergeAgentWorktree } = await import(dist('core/worktree-merge.js'));
const tmpBase = fs.realpathSync(os.tmpdir());
process.env.GIT_CEILING_DIRECTORIES = tmpBase;

const sh = (cmd, cwd) => execSync(cmd, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

function fixture() {
  const dir = fs.mkdtempSync(path.join(tmpBase, 'nativ-mb-'));
  sh('git init -b main', dir);
  sh('git config user.name t && git config user.email t@t.dev', dir);
  fs.writeFileSync(path.join(dir, '.gitignore'), '.ai/\n.worktrees/\n.nativ/\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  sh('git add . && git commit -m init', dir);
  fs.mkdirSync(path.join(dir, '.ai'));
  const plan = { version: '1', projectName: 'p', milestones: [{ id: 'm1' }, { id: 'm2' }], tasks: [] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  return dir;
}

const dir = fixture();
const state = { baseBranch: 'main' };
try {
  const m1 = ensureMilestoneBranch(dir, state, 'm1');
  assert.equal(m1.branch, 'nativ/m1');
  assert.equal(m1.createdFrom, 'main');
  assert.ok(fs.existsSync(path.join(m1.worktreeDir, '.git')));
  assert.equal(ensureMilestoneBranch(dir, state, 'm1').createdFrom, null);

  // A task branch merges into the milestone worktree, not the owner's checkout.
  sh('git worktree add .worktrees/task-t1 -b agent/task-t1 nativ/m1', dir);
  fs.writeFileSync(path.join(dir, '.worktrees', 'task-t1', 'b.txt'), 'b\n');
  sh('git add . && git commit -m work', path.join(dir, '.worktrees', 'task-t1'));
  const mainHead = sh('git rev-parse main', dir);
  const out = mergeAgentWorktree(dir, 't1', { intoDir: m1.worktreeDir });
  assert.ok(out.merged && out.cleanedUp, out.message);
  assert.ok(fs.existsSync(path.join(m1.worktreeDir, 'b.txt')));
  assert.equal(sh('git branch --show-current', dir), 'main');
  assert.equal(sh('git rev-parse main', dir), mainHead);
  assert.ok(!fs.existsSync(path.join(dir, 'b.txt')));
  assert.equal(sh('git status --porcelain', dir), '');

  // m2 stacks on the unmerged m1.
  const m2 = ensureMilestoneBranch(dir, state, 'm2');
  assert.equal(m2.createdFrom, 'nativ/m1');
  assert.ok(fs.existsSync(path.join(m2.worktreeDir, 'b.txt')));

  // Once m1 is merged into main, a new milestone starts from the base.
  sh('git merge nativ/m1 --no-edit', dir);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
}
if (!process.exitCode) {
  try {
    sh('git worktree remove --force .worktrees/milestone-m2', dir);
    sh('git branch -D nativ/m2', dir);
    const again = ensureMilestoneBranch(dir, state, 'm2');
    assert.equal(again.createdFrom, 'main');
    console.log('milestone branch tests passed');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
}
fs.rmSync(dir, { recursive: true, force: true });
