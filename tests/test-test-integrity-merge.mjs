import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TestIntegrityGuard } from '../dist/governor/test-integrity.js';
import { CircuitBreaker } from '../dist/governor/circuit-breaker.js';

const SUITE = "test('a', () => { assert(1); assert(2); });\n";
const git = (cwd, ...args) => {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(res.status, 0, `git ${args.join(' ')}: ${res.stderr}`);
  return res.stdout.trim();
};
const commit = (dir, msg) => {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
};
const file = (dir, name) => path.join(dir, 'tests', `test-${name}.mjs`);

// Main checkout on `main` with two suites, plus a linked task worktree with its baseline recorded.
function makeRepo() {
  const main = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-merge-'));
  git(main, 'init', '-q', '-b', 'main');
  git(main, 'config', 'user.email', 't@example.com');
  git(main, 'config', 'user.name', 'T');
  fs.mkdirSync(path.join(main, 'tests'));
  for (const name of ['old', 'keep']) fs.writeFileSync(file(main, name), SUITE);
  commit(main, 'base');
  const task = `${main}-task`;
  git(main, 'worktree', 'add', '-q', '-b', 'task', task);
  CircuitBreaker.recordBaseline(task, 'task-1', git(task, 'rev-parse', 'HEAD'));
  return { main, task };
}

const run = (dir) => TestIntegrityGuard.evaluate(dir, 'task-1');
const mainRetiresOld = (main) => {
  fs.rmSync(file(main, 'old'));
  commit(main, 'main retires old');
};
const mergeMain = (task) => git(task, 'merge', '-q', '--no-ff', '-m', 'merge main', 'main');

// Main deletes a test and is merged in: not the task's doing.
let { main, task } = makeRepo();
fs.writeFileSync(path.join(task, 'work.txt'), 'x');
commit(task, 'task work');
mainRetiresOld(main);
mergeMain(task);
let report = run(task);
assert.equal(report.baselineRecorded, true, 'baseline was recorded');
assert.equal(report.approved, true, 'merged-in deletion passes');

// After the merge the task deletes a test itself: still caught.
fs.rmSync(file(task, 'keep'));
report = run(task);
assert.equal(report.approved, false);
assert.deepEqual(report.findings.map((f) => f.path), ['tests/test-keep.mjs']);

// The task removes assertions after the merge: still caught.
({ main, task } = makeRepo());
mainRetiresOld(main);
mergeMain(task);
fs.writeFileSync(file(task, 'keep'), "test('a', () => {});\n");
report = run(task);
assert.equal(report.approved, false);
assert.equal(report.findings[0].rule, 'TEST_ASSERTIONS_REMOVED');

// The task deletes a test before the merge: still caught.
({ main, task } = makeRepo());
fs.rmSync(file(task, 'keep'));
commit(task, 'task deletes keep');
mainRetiresOld(main);
mergeMain(task);
report = run(task);
assert.equal(report.approved, false);
assert.deepEqual(report.findings.map((f) => f.path), ['tests/test-keep.mjs']);

// Fast-forward to main before any task commit, then the task commits its own change: passes.
({ main, task } = makeRepo());
mainRetiresOld(main);
git(task, 'merge', '-q', '--ff-only', 'main');
fs.writeFileSync(path.join(task, 'work.txt'), 'x');
commit(task, 'task work');
assert.equal(run(task).approved, true, 'fast-forwarded deletion passes');

// After a fast-forward the task's own deletion is still caught.
fs.rmSync(file(task, 'keep'));
report = run(task);
assert.equal(report.approved, false);
assert.deepEqual(report.findings.map((f) => f.path), ['tests/test-keep.mjs']);

console.log('test-integrity merge: ok');
