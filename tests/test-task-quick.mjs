// task quick: create and start in one step, required options, origin, scope guard, lite plan.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initProject } from '../src/tools/init.ts';
import { planStore } from '../src/modules/plan/index.ts';
import { runTaskQuick } from '../src/commands/task/task-quick.ts';
import { checkWrite } from '../dist/core/enforcement.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-quick-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.NATIV_HOME = home;
process.env.NATIV_HEADLESS = '1';
process.env.NATIV_AGENT_ID = 'quick-test';
delete process.env.NATIV_ROLE;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-quick-'));
execFileSync('git', ['init', '-q'], { cwd: root });
execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'init'], { cwd: root });
initProject(root, { detectBinary: () => false, lite: true, legacyState: true });
const readPlan = () => JSON.parse(fs.readFileSync(planStore.planStorePath(root), 'utf8'));
assert.deepEqual(readPlan().milestones, [], 'lite plan starts empty');

const log = console.log;
const err = console.error;
console.log = () => {};
console.error = () => {};
const refused = [];
for (const o of [
  { check: 'node -v' },
  { files: 'src/**', check: '' },
  { files: '  ', check: 'node -v' },
  { files: 'src/**' },
]) {
  process.exitCode = 0;
  const out = await runTaskQuick('Goal', root, o);
  refused.push([out, process.exitCode]);
}
process.exitCode = 0;
const ok = await runTaskQuick('Fix the thing', root, { files: 'src/a.ts,docs/*.md', check: 'node -v' });
console.log = log;
console.error = err;

for (const [out, code] of refused) {
  assert.equal(out, null, 'refused without files or check');
  assert.equal(code, 1, 'refusal sets exit code 1');
}
assert.deepEqual(readPlan().milestones.length, 1, 'only the accepted call wrote the plan');

const task = readPlan().milestones[0].tasks[0];
assert.equal(ok.task.id, task.id);
assert.equal(task.status, 'in_progress', 'created and started in one step');
assert.ok(task.claimedBy, 'claimed');
assert.equal(task.origin, 'quick');
assert.equal(task.fastPath, true);
assert.equal(task.title, 'Fix the thing');
assert.deepEqual(task.targetFiles, ['src/a.ts', 'docs/*.md']);
assert.equal(task.verificationCommand, 'node -v');
assert.equal(readPlan().milestones[0].fastPath, true, 'lite plan got a fast-path milestone');

// The scope guard applies to the task's files.
const guard = (file) => checkWrite({
  filePath: path.join(root, file), toolName: 'Write', cwd: root, role: 'worker', mode: 'block',
}).decision;
assert.equal(guard('src/a.ts'), 'allow', 'in-scope file allowed');
assert.notEqual(guard('src/other.ts'), 'allow', 'out-of-scope file not allowed');

console.log('test-task-quick: ok');
