import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPlanPropose, runPlanEdit } from '../dist/commands/plan.js';

console.log('--- Starting Plan Command retiresTests Tests ---');

const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true',
});

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plan-retires-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    version: '1.0.0', projectName: 'p', status: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'm', status: 'in_progress', tasks: [task('task-1'), task('task-2')] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

const planTask = (dir, id) => JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'))
  .milestones[0].tasks.find((t) => t.id === id);

async function capture(fn) {
  const out = [];
  const err = [];
  const [log, error] = [console.log, console.error];
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  process.exitCode = 0;
  try {
    await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
  const code = process.exitCode;
  process.exitCode = 0;
  return { out: out.join('\n'), err: err.join('\n'), code };
}

const dir = makeProject();

// propose: stored as a proposal, plan untouched
let r = await capture(() => runPlanPropose('task-1', dir, {
  reason: 'old suite goes away', retiresTests: 'tests/a.mjs, tests/b.mjs', by: 'worker', json: true,
}));
assert.equal(r.code, 0, r.err);
assert.deepEqual(JSON.parse(r.out).change.retiresTests, ['tests/a.mjs', 'tests/b.mjs']);
assert.equal(planTask(dir, 'task-1').retiresTests, undefined);

// propose: --drop excludes it
r = await capture(() => runPlanPropose('task-2', dir, {
  reason: 'gone', drop: true, retiresTests: 'tests/a.mjs', by: 'worker',
}));
assert.equal(r.code, 1);
assert.match(r.err, /excludes every other/);

// edit: applied now
r = await capture(() => runPlanEdit('task-1', dir, {
  reason: 'retire', retiresTests: 'tests/a.mjs', json: true,
}));
assert.equal(r.code, 0, r.err);
assert.deepEqual(JSON.parse(r.out).change.retiresTests, ['tests/a.mjs']);
assert.deepEqual(planTask(dir, 'task-1').retiresTests, ['tests/a.mjs']);

// edit: empty value clears
r = await capture(() => runPlanEdit('task-1', dir, { reason: 'clear', retiresTests: '', json: true }));
assert.equal(r.code, 0, r.err);
assert.equal(planTask(dir, 'task-1').retiresTests, undefined);

// edit: a path outside tests/ is refused
r = await capture(() => runPlanEdit('task-1', dir, { reason: 'bad', retiresTests: 'src/x.ts' }));
assert.equal(r.code, 1);
assert.match(r.err, /tests\//);

fs.rmSync(dir, { recursive: true, force: true });
console.log('--- Plan Command retiresTests Tests Passed ---');
