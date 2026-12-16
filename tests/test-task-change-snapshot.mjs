import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { taskChanges } from '../dist/core/activity/git-changes.js';
import { snapshotDirtyFiles } from '../dist/app/task-change-check.js';
import { CircuitBreaker } from '../dist/governor/circuit-breaker.js';

console.log('--- Task change snapshot ---');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-snap-'));
fs.mkdirSync(path.join(dir, '.ai'));
git(dir, 'init', '-q');
git(dir, 'config', 'user.email', 't@example.com');
git(dir, 'config', 'user.name', 'T');
git(dir, 'config', 'commit.gpgsign', 'false');
for (const f of ['dirty.txt', 'edited.txt', 'clean.txt']) fs.writeFileSync(path.join(dir, f), 'v0\n');
git(dir, 'add', '-A');
git(dir, 'commit', '-qm', 'init');
fs.writeFileSync(path.join(dir, 'dirty.txt'), 'before\n');
fs.writeFileSync(path.join(dir, 'edited.txt'), 'before\n');

const head = git(dir, 'rev-parse', 'HEAD');
CircuitBreaker.recordBaseline(dir, 'task-1', head);
CircuitBreaker.recordStartSnapshot(dir, 'task-1', await snapshotDirtyFiles(dir, dir));
fs.writeFileSync(path.join(dir, 'edited.txt'), 'after\n');
fs.writeFileSync(path.join(dir, 'clean.txt'), 'after\n');

const names = async (id) => {
  const r = await taskChanges(dir, id, { full: true });
  r.files = r.files.filter((f) => !f.path.startsWith('.ai/'));
  return r;
};
const res = await names('task-1');
const paths = res.files.map((f) => f.path).sort();
assert.deepEqual(paths, ['clean.txt', 'edited.txt']);
assert.ok(!res.diff.includes('dirty.txt'));
console.log('  ok dirty-and-untouched dropped, edited kept');

// No snapshot: falls back to the start commit
CircuitBreaker.recordBaseline(dir, 'task-2', head);
const old = (await names('task-2')).files.map((f) => f.path).sort();
assert.deepEqual(old, ['clean.txt', 'dirty.txt', 'edited.txt']);
console.log('  ok no snapshot uses start commit');

// A repo with no commits: snapshot uses staged plus untracked files
const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-snap-fresh-'));
git(fresh, 'init', '-q');
fs.writeFileSync(path.join(fresh, 'staged.txt'), 'a\n');
git(fresh, 'add', 'staged.txt');
fs.writeFileSync(path.join(fresh, 'loose.txt'), 'b\n');
const freshSnap = await snapshotDirtyFiles(fresh, fresh);
assert.deepEqual(Object.keys(freshSnap).sort(), ['loose.txt', 'staged.txt']);
console.log('  ok repo without commits snapshots staged and untracked files');

// Other git failures still surface
const broken = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-snap-broken-'));
git(broken, 'init', '-q');
fs.writeFileSync(path.join(broken, '.git', 'index'), 'garbage\n');
await assert.rejects(() => snapshotDirtyFiles(broken, broken));
console.log('  ok other git failures surface');
console.log('Task change snapshot tests passed');
