import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkTaskChange, snapshotDirtyFiles } from '../dist/app/task-change-check.js';
import { CircuitBreaker } from '../dist/governor/circuit-breaker.js';

console.log('--- Gate main checkout edits ---');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-mainco-')));
git(dir, 'init', '-q');
git(dir, 'config', 'user.email', 't@example.com');
git(dir, 'config', 'user.name', 'T');
git(dir, 'config', 'commit.gpgsign', 'false');
fs.writeFileSync(path.join(dir, 'a.txt'), 'v0\n');
git(dir, 'add', '-A');
git(dir, 'commit', '-qm', 'init');
const wt = path.join(dir, '..', `${path.basename(dir)}-wt`);
git(dir, 'worktree', 'add', '-q', '-b', 'agent/t1', wt);
CircuitBreaker.recordBaseline(dir, 'task-1', git(dir, 'rev-parse', 'HEAD'));
const task = { id: 'task-1', targetFiles: ['a.txt'] };

assert.equal((await checkTaskChange(dir, task, wt)).code, 'no_change');
console.log('  ok clean main checkout keeps no_change');

fs.writeFileSync(path.join(dir, 'a.txt'), 'v1\n');
const res = await checkTaskChange(dir, task, wt);
assert.equal(res.code, 'main_checkout_edits');
assert.match(res.reason, /a\.txt/);
assert.ok(res.reason.includes(wt));
console.log('  ok main edits refused, naming file and worktree');

fs.writeFileSync(path.join(wt, 'a.txt'), 'v2\n');
assert.equal((await checkTaskChange(dir, task, wt)).code, 'main_checkout_edits');
console.log('  ok refused even when the worktree also changed');

CircuitBreaker.recordStartSnapshot(dir, 'task-1', await snapshotDirtyFiles(dir, dir));
assert.notEqual((await checkTaskChange(dir, task, wt))?.code, 'main_checkout_edits');
console.log('  ok files dirty at start are not blamed');

fs.writeFileSync(path.join(dir, 'a.txt'), 'v3\n');
assert.equal((await checkTaskChange(dir, task, wt)).code, 'main_checkout_edits');
console.log('  ok edits after start are blamed');

fs.writeFileSync(path.join(dir, 'a.txt'), 'v3\n');
assert.notEqual((await checkTaskChange(dir, task, dir))?.code, 'main_checkout_edits');
console.log('  ok no worktree: unchanged behaviour');
console.log('Gate main checkout tests passed');
