import assert from 'node:assert/strict';
import path from 'node:path';
import { makeTmpRoot } from './helpers/tmp-root.mjs';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { resolveState, ensureProjectId, registerProject } from '../src/modules/state/index.ts';

const tmp = makeTmpRoot('state-ext-');
const home = path.join(tmp, 'home');
fs.mkdirSync(home);
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' });
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
git(repo, 'init', '-q');
git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'first');

// Not registered: legacy shape, no id.
assert.equal(resolveState(repo, { home }).mode, 'legacy');
assert.equal(resolveState(repo, { home }).projectId, null);

const id = ensureProjectId(repo);
assert.equal(resolveState(repo, { home }).mode, 'legacy');
registerProject(home, id, repo);

const ext = resolveState(repo, { home });
const real = fs.realpathSync(repo).toLowerCase();
assert.equal(ext.mode, 'external');
assert.equal(ext.projectId, id);
assert.equal(ext.projectRoot.toLowerCase(), real);
assert.equal(ext.stateDir, path.join(home, 'projects', id));
assert.equal(ext.settingsDir, path.join(home, 'projects', id, 'local'));
assert.equal(ext.worktreesDir, path.join(home, 'worktrees', id));

// A subfolder and a linked worktree resolve to the main checkout.
fs.mkdirSync(path.join(repo, 'sub'));
assert.equal(resolveState(path.join(repo, 'sub'), { home }).projectId, id);
const wt = path.join(tmp, 'wt');
git(repo, 'worktree', 'add', '-q', wt, '-b', 'x');
const fromWt = resolveState(wt, { home });
assert.equal(fromWt.mode, 'external');
assert.equal(fromWt.projectRoot.toLowerCase(), real);

// An in-tree .ai wins (legacy).
fs.mkdirSync(path.join(repo, '.ai'));
assert.equal(resolveState(repo, { home }).mode, 'legacy');
fs.rmSync(path.join(repo, '.ai'), { recursive: true });

// Only .ai/ counts as in-tree state: setup can leave a stray .nativ/ behind (external).
fs.mkdirSync(path.join(repo, '.nativ'));
assert.equal(resolveState(repo, { home }).mode, 'external');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('state external ok');
