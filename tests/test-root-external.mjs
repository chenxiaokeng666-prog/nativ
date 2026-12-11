import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
const { resolveProjectRoot, resolveMainRoot } = await import('../src/modules/state/index.ts');
const real = fs.realpathSync(p.repo).toLowerCase();
const same = (got) => assert.equal(fs.realpathSync(got).toLowerCase(), real);

fs.mkdirSync(path.join(p.repo, 'sub'));
const wtInTree = path.join(p.repo, '.worktrees', 'task-1');
const wtHome = path.join(p.home, 'worktrees', p.id, 'task-2');
git(p.repo, 'worktree', 'add', '-q', wtInTree, '-b', 'a');
fs.mkdirSync(path.dirname(wtHome), { recursive: true });
git(p.repo, 'worktree', 'add', '-q', wtHome, '-b', 'b');

for (const dir of [p.repo, path.join(p.repo, 'sub'), wtInTree, wtHome]) {
  same(resolveProjectRoot(dir));
  same(resolveMainRoot(dir));
}

// Unregistered repo: legacy behaviour, the start folder itself.
const q = makeExternalProject({ home: path.join(p.tmp, 'other-home'), register: false });
const sub = path.join(q.repo, 'sub');
fs.mkdirSync(sub);
assert.equal(resolveProjectRoot(sub), sub);
q.cleanup();

// An in-tree .ai wins over the registered id.
fs.mkdirSync(path.join(p.repo, 'sub', '.ai'));
assert.equal(resolveProjectRoot(path.join(p.repo, 'sub')), path.join(p.repo, 'sub'));

p.cleanup();
console.log('root external ok');
