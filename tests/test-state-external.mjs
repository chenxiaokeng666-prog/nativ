import assert from 'node:assert/strict';
import path from 'node:path';
import { makeTmpRoot } from './helpers/tmp-root.mjs';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { resolveState, ensureProjectId, registerProject } from '../src/modules/state/index.ts';
import { unmanagedNotesDir } from '../src/modules/state/state-paths.ts';
import { writeSettings } from '../src/core/settings/load.ts';

const tmp = makeTmpRoot('state-ext-');
const home = path.join(tmp, 'home');
fs.mkdirSync(home);
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' });
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
git(repo, 'init', '-q');
git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'first');

// Not registered: unmanaged, notes folder in the home, nothing created.
const un = resolveState(repo, { home });
assert.equal(un.mode, 'unmanaged');
assert.match(path.basename(un.stateDir), /^_repo-[0-9a-f]{12}$/);
assert.equal(un.stateDir, unmanagedNotesDir(repo, home));
assert.equal(un.settingsDir, path.join(un.stateDir, 'local'));
assert.equal(un.worktreesDir, path.join(home, 'worktrees', path.basename(un.stateDir)));
assert.equal(fs.existsSync(un.stateDir), false);
assert.equal(fs.existsSync(path.join(repo, '.nativ')), false);
assert.equal(resolveState(repo, { home }).projectId, null);

const id = ensureProjectId(repo);
assert.equal(resolveState(repo, { home }).mode, 'unmanaged');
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
fs.rmSync(path.join(repo, '.nativ'), { recursive: true });

// A folder without git, and a subfolder of a repo, share one notes folder per project folder.
const plain = path.join(tmp, 'plain');
fs.mkdirSync(plain);
const p1 = resolveState(plain, { home });
assert.equal(p1.mode, 'unmanaged');
assert.equal(p1.projectId, null);
const loose = path.join(tmp, 'loose');
fs.mkdirSync(loose);
git(loose, 'init', '-q');
fs.mkdirSync(path.join(loose, 'sub'));
const l1 = resolveState(loose, { home });
assert.equal(resolveState(path.join(loose, 'sub'), { home }).stateDir, l1.stateDir);
assert.notEqual(l1.stateDir, p1.stateDir);

// writeSettings creates config.json in the notes folder, no .ai/ or .nativ/ in the folder.
process.env.NATIV_HOME = home;
writeSettings(plain, { language: 'en' });
assert.equal(fs.existsSync(path.join(p1.settingsDir, 'config.json')), true);
assert.equal(fs.existsSync(path.join(plain, '.ai')), false);
assert.equal(fs.existsSync(path.join(plain, '.nativ')), false);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('state external ok');
