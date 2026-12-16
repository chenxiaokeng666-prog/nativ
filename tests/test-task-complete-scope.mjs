import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveState, statePath } from '../dist/modules/state/index.js';
import { checkTaskScope, snapshotDirtyFiles, gateOutput } from '../dist/app/task-change-check.js';
import { recordGateLeftovers } from '../dist/core/task-ledger.js';
import { CircuitBreaker } from '../dist/governor/circuit-breaker.js';

console.log('--- Task complete scope ---');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-scope-')));
git(dir, 'init', '-q');
git(dir, 'config', 'user.email', 't@example.com');
git(dir, 'config', 'user.name', 'T');
git(dir, 'config', 'commit.gpgsign', 'false');
fs.writeFileSync(path.join(dir, 'a.txt'), 'v0\n');
fs.writeFileSync(path.join(dir, 'b.txt'), 'v0\n');
git(dir, 'add', '-A');
git(dir, 'commit', '-qm', 'init');
CircuitBreaker.recordBaseline(dir, 'task-1', git(dir, 'rev-parse', 'HEAD'));
const task = { id: 'task-1', targetFiles: ['a.txt'] };
const configFile = statePath(resolveState(dir), 'config');
const setMode = (enforcement) => {
  fs.mkdirSync(path.dirname(configFile), { recursive: true });
  fs.writeFileSync(configFile, JSON.stringify({ enforcement }));
};

fs.writeFileSync(path.join(dir, 'a.txt'), 'v1\n');
setMode('block');
assert.equal(await checkTaskScope(dir, task, dir), null);
console.log('  ok in scope passes');

fs.writeFileSync(path.join(dir, 'b.txt'), 'v1\n');
const res = await checkTaskScope(dir, task, dir);
assert.equal(res.code, 'out_of_scope');
assert.match(res.reason, /b\.txt/);
assert.match(res.reason, /plan edit task-1 --add-files/);
console.log('  ok block refuses and names files');

fs.writeFileSync(path.join(dir, 'b.txt'), 'v0\n');
git(dir, 'checkout', 'b.txt');
setMode('block');
const before = await snapshotDirtyFiles(dir, dir);
fs.writeFileSync(path.join(dir, 'runs.txt'), 'out\n');
const after = await snapshotDirtyFiles(dir, dir);
assert.equal((await checkTaskScope(dir, task, dir)).code, 'out_of_scope');
recordGateLeftovers(dir, 'task-1', gateOutput(before, after));
assert.equal(await checkTaskScope(dir, task, dir), null);
console.log('  ok unchanged check output is ignored');

fs.writeFileSync(path.join(dir, 'runs.txt'), 'edited\n');
assert.match((await checkTaskScope(dir, task, dir)).reason, /runs\.txt/);
fs.writeFileSync(path.join(dir, 'runs.txt'), 'out\n');
fs.writeFileSync(statePath(resolveState(dir), 'plan'), '{}');
assert.equal(await checkTaskScope(dir, task, dir), null);
console.log('  ok edited leftover refuses, state files ignored');

setMode('warn');
assert.equal(await checkTaskScope(dir, task, dir), null);
console.log('  ok warn completes');
// A node_modules link in the work dir is nativ's own, a real folder is not.
const task2 = { id: 'task-2', targetFiles: ['a.txt'] };
fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n');
git(dir, 'add', '-A');
git(dir, 'commit', '-qm', 'ignore');
CircuitBreaker.recordBaseline(dir, 'task-2', git(dir, 'rev-parse', 'HEAD'));
const linkTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-scope-nm-'));
fs.symlinkSync(linkTarget, path.join(dir, 'node_modules'), 'junction');
fs.writeFileSync(path.join(dir, 'a.txt'), 'v2\n');
setMode('block');
assert.equal(await checkTaskScope(dir, task2, dir), null);
assert.equal(Object.hasOwn(await snapshotDirtyFiles(dir, dir), 'node_modules'), false);
fs.writeFileSync(path.join(dir, 'other.txt'), 'x\n');
assert.match((await checkTaskScope(dir, task2, dir)).reason, /other\.txt/);
console.log('  ok node_modules link ignored, other files still refused');

// A real untracked node_modules folder is the task's change; a .ai link is not.
const task3 = { id: 'task-3', targetFiles: ['a.txt'] };
fs.rmSync(path.join(dir, 'node_modules'), { recursive: true });
fs.writeFileSync(path.join(dir, '.gitignore'), '');
fs.rmSync(path.join(dir, 'other.txt'));
git(dir, 'add', '-A');
git(dir, 'commit', '-qm', 'unignore');
CircuitBreaker.recordBaseline(dir, 'task-3', git(dir, 'rev-parse', 'HEAD'));
fs.writeFileSync(path.join(dir, 'a.txt'), 'v3\n');
fs.symlinkSync(linkTarget, path.join(dir, '.ai'), 'junction');
assert.equal(await checkTaskScope(dir, task3, dir), null);
assert.equal(Object.hasOwn(await snapshotDirtyFiles(dir, dir), '.ai'), false);
fs.mkdirSync(path.join(dir, 'node_modules'));
fs.writeFileSync(path.join(dir, 'node_modules', 'pkg.js'), 'x\n');
assert.match((await checkTaskScope(dir, task3, dir)).reason, /node_modules/);
console.log('  ok real node_modules refused, .ai link not counted');
console.log('Task complete scope tests passed');
