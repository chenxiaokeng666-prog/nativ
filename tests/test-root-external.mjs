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

// Submodule and separate git folder: the top of their own working folder, not null.
const { resolveGitMainRoot } = await import('../src/core/root-resolver.ts');
const idents = ['-c', 'user.name=t', '-c', 'user.email=t@t'];
const subSrc = path.join(p.tmp, 'sub-src');
fs.mkdirSync(subSrc);
git(subSrc, 'init', '-q');
git(subSrc, ...idents, 'commit', '--allow-empty', '-qm', 'x');
git(p.repo, '-c', 'protocol.file.allow=always', ...idents, 'submodule', 'add', '-q', subSrc, 'mod');
const mod = path.join(p.repo, 'mod');
assert.ok(fs.lstatSync(path.join(mod, '.git')).isFile());
fs.mkdirSync(path.join(mod, 'deep'));
const realOf = (d) => fs.realpathSync(d);
assert.equal(realOf(resolveGitMainRoot(mod)), realOf(mod));
assert.equal(realOf(resolveGitMainRoot(path.join(mod, 'deep'))), realOf(mod));

const sep = path.join(p.tmp, 'sep-work');
fs.mkdirSync(sep);
git(sep, 'init', '-q', '--separate-git-dir', path.join(p.tmp, 'sep-git'));
fs.mkdirSync(path.join(sep, 'd'));
assert.equal(realOf(resolveGitMainRoot(sep)), realOf(sep));
assert.equal(realOf(resolveGitMainRoot(path.join(sep, 'd'))), realOf(sep));

// Plain repo, subfolder and linked worktree resolve to the main checkout; inside .git as before.
same(resolveGitMainRoot(p.repo));
same(resolveGitMainRoot(path.join(p.repo, 'sub')));
same(resolveGitMainRoot(wtInTree));
same(resolveGitMainRoot(path.join(p.repo, '.git')));
assert.equal(resolveGitMainRoot(path.join(p.tmp, 'sub-nonexistent-parent')), null);
const plain = path.join(p.tmp, 'not-git');
fs.mkdirSync(plain);
assert.equal(resolveGitMainRoot(plain), null);

p.cleanup();
console.log('root external ok');
