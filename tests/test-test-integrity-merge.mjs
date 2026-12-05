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

// Repo on `main` with two suites; a task branch starts with its baseline recorded.
function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-merge-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 'T');
  fs.mkdirSync(path.join(dir, 'tests'));
  for (const name of ['old', 'keep']) fs.writeFileSync(file(dir, name), SUITE);
  commit(dir, 'base');
  git(dir, 'checkout', '-q', '-b', 'task');
  CircuitBreaker.recordBaseline(dir, 'task-1', git(dir, 'rev-parse', 'HEAD'));
  return dir;
}

const run = (dir) => TestIntegrityGuard.evaluate(dir, 'task-1');

// Main deletes a test and is merged in: not the task's doing.
let dir = makeRepo();
fs.writeFileSync(path.join(dir, 'work.txt'), 'x');
commit(dir, 'task work');
git(dir, 'checkout', '-q', 'main');
fs.rmSync(file(dir, 'old'));
commit(dir, 'main retires old');
git(dir, 'checkout', '-q', 'task');
git(dir, 'merge', '-q', '--no-ff', '-m', 'merge main', 'main');
let report = run(dir);
assert.equal(report.baselineRecorded, true, 'baseline was recorded');
assert.equal(report.approved, true, 'merged-in deletion passes');

// After the merge the task deletes a test itself: still caught.
fs.rmSync(file(dir, 'keep'));
report = run(dir);
assert.equal(report.approved, false);
assert.deepEqual(report.findings.map((f) => f.path), ['tests/test-keep.mjs']);

// The task removes assertions after the merge: still caught.
dir = makeRepo();
git(dir, 'checkout', '-q', 'main');
fs.rmSync(file(dir, 'old'));
commit(dir, 'main retires old');
git(dir, 'checkout', '-q', 'task');
git(dir, 'merge', '-q', '--no-ff', '-m', 'merge main', 'main');
fs.writeFileSync(file(dir, 'keep'), "test('a', () => {});\n");
report = run(dir);
assert.equal(report.approved, false);
assert.equal(report.findings[0].rule, 'TEST_ASSERTIONS_REMOVED');

// The task deletes a test before the merge: still caught.
dir = makeRepo();
fs.rmSync(file(dir, 'keep'));
commit(dir, 'task deletes keep');
git(dir, 'checkout', '-q', 'main');
fs.rmSync(file(dir, 'old'));
commit(dir, 'main retires old');
git(dir, 'checkout', '-q', 'task');
git(dir, 'merge', '-q', '--no-ff', '-m', 'merge main', 'main');
report = run(dir);
assert.equal(report.approved, false);
assert.deepEqual(report.findings.map((f) => f.path), ['tests/test-keep.mjs']);

console.log('test-integrity merge: ok');
