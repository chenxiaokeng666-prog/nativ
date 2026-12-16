import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { addTask, startTask, completeTask, blockTask } from '../src/app/index.ts';
import { runTaskStart, runTaskBlock } from '../src/commands/task/task-lifecycle.ts';

console.log('--- task use cases return data and never print ---');

delete process.env.NATIV_AGENT_ID;
delete process.env.NATIV_RUN_ID;

function task(id, extra = {}) {
  return {
    id, title: `Task ${id}`, description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: [], status: 'pending', verificationCommand: '', notes: '', ...extra,
  };
}

function makeProject(tasks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-app-task-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const plan = {
    version: '1.0.0', projectName: 'app', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

const readPlan = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'));
const statusOf = (dir, id) => readPlan(dir).milestones[0].tasks.find((t) => t.id === id)?.status;

// Runs fn and fails the test when anything reaches stdout, stderr or the console.
async function silent(fn) {
  const writes = [];
  const saved = {
    out: process.stdout.write, err: process.stderr.write,
    log: console.log, error: console.error, warn: console.warn,
  };
  const spy = (...args) => { writes.push(String(args[0])); return true; };
  process.stdout.write = spy;
  process.stderr.write = spy;
  console.log = spy;
  console.error = spy;
  console.warn = spy;
  try {
    return await fn();
  } finally {
    Object.assign(process.stdout, { write: saved.out });
    Object.assign(process.stderr, { write: saved.err });
    Object.assign(console, { log: saved.log, error: saved.error, warn: saved.warn });
    assert.deepEqual(writes, [], `a use case printed: ${writes.join('|')}`);
  }
}

const never = () => false;
const noCheck = () => null;
const deps = { planCheck: noCheck, queueOwnsLoop: never };

// add
const addDir = makeProject([task('task-01')]);
const added = await silent(() => addTask({ title: 'New', root: addDir, options: { verify: 'node -e 0' } }, { planCheck: noCheck }));
assert.equal(added.ok, true);
assert.equal(added.result.task.id, 'task-02');
assert.equal(statusOf(addDir, 'task-02'), 'pending');

// A plan with no milestones gets a first one; a finished plan names --new-milestone.
const emptyDir = makeProject([]);
const emptyPlan = readPlan(emptyDir);
emptyPlan.milestones = [];
emptyPlan.activeMilestoneId = '';
fs.writeFileSync(path.join(emptyDir, '.ai', 'master_plan.json'), JSON.stringify(emptyPlan));
const first = await silent(() => addTask({ title: 'First', root: emptyDir }, { planCheck: noCheck }));
assert.equal(first.ok, true);
assert.equal(first.result.createdMilestone, true);
assert.equal(readPlan(emptyDir).milestones[0].tasks.length, 1);
assert.equal(readPlan(emptyDir).activeMilestoneId, first.result.milestoneId);

const doneDir = makeProject([]);
const donePlan = readPlan(doneDir);
donePlan.milestones[0].status = 'completed';
fs.writeFileSync(path.join(doneDir, '.ai', 'master_plan.json'), JSON.stringify(donePlan));
const finished = await silent(() => addTask({ title: 'Late', root: doneDir }, { planCheck: noCheck }));
assert.equal(finished.code, 'NO_OPEN_MILESTONE');
for (const flag of ['--new-milestone <name>', '--milestone', '--fast-path']) {
  assert.ok(finished.message.includes(flag), `refusal names ${flag}`);
}

const badAgent = await silent(() => addTask({ title: 'X', root: addDir, options: { agent: 'nope' } }, { planCheck: noCheck }));
assert.deepEqual([badAgent.ok, badAgent.code], [false, 'INVALID_AGENT']);
const badDep = await silent(() => addTask({ title: 'X', root: addDir, options: { deps: 'task-99' } }, { planCheck: noCheck }));
assert.equal(badDep.code, 'UNKNOWN_DEPENDENCY');
const rejected = await silent(() => addTask({ title: 'X', root: addDir }, { planCheck: () => 'plan says no' }));
assert.deepEqual([rejected.code, rejected.message], ['PLAN_CHECK_FAILED', 'plan says no']);
assert.equal(readPlan(addDir).milestones[0].tasks.length, 2, 'refused adds write nothing');

// start
const dir = makeProject([
  task('task-01', { verificationCommand: 'node -e 0' }),
  task('task-02', { dependencies: ['task-01'] }),
  task('task-03', { verificationCommand: 'node -e "process.exit(1)"' }),
]);
const missing = await silent(() => startTask({ taskId: 'nope', root: dir }, deps));
assert.deepEqual([missing.ok, missing.code], [false, 'not_found']);
assert.match(missing.reason, /not found/);
const waits = await silent(() => startTask({ taskId: 'task-02', root: dir }, deps));
assert.equal(waits.ok, false, 'unfinished dependency refuses');
const queued = await silent(() => startTask({ taskId: 'task-01', root: dir }, { ...deps, queueOwnsLoop: () => true }));
assert.equal(queued.code, 'queue');
const planned = await silent(() => startTask({ taskId: 'task-01', root: dir }, { ...deps, planCheck: () => 'no plan' }));
assert.deepEqual([planned.code, planned.reason], ['plan_check', 'no plan']);
assert.equal(statusOf(dir, 'task-01'), 'pending');
const started = await silent(() => startTask({ taskId: 'task-01', root: dir }, deps));
assert.equal(started.ok, true);
assert.equal(statusOf(dir, 'task-01'), 'in_progress');

// complete
const unknown = await silent(() => completeTask({ taskId: 'nope', root: dir }));
assert.deepEqual([unknown.ok, unknown.code], [false, 'not_found']);
const done = await silent(() => completeTask({ taskId: 'task-01', root: dir }));
assert.equal(done.ok, true);
assert.equal(done.info.verification.kind, 'passed');
assert.equal(statusOf(dir, 'task-01'), 'completed');
const again = await silent(() => completeTask({ taskId: 'task-01', root: dir }));
assert.deepEqual([again.ok, again.code], [false, 'changed']);

// complete: three failed checks block the task
await silent(() => startTask({ taskId: 'task-03', root: dir }, deps));
let last;
for (let i = 0; i < 3; i++) last = await silent(() => completeTask({ taskId: 'task-03', root: dir }));
assert.equal(last.code, 'verify_failed');
assert.equal(last.failure.exitCode, 1);
assert.equal(last.blocked?.ok, true, 'the third failure blocks the task');
assert.equal(statusOf(dir, 'task-03'), 'blocked');
const stuck = await silent(() => completeTask({ taskId: 'task-03', root: dir }));
assert.equal(stuck.code, 'blocked');

// block
const noReason = await silent(() => blockTask({ taskId: 'task-02', reason: '  ', root: dir }));
assert.deepEqual([noReason.ok, noReason.code], [false, 'no_reason']);
const noTask = await silent(() => blockTask({ taskId: 'nope', reason: 'why', root: dir }));
assert.equal(noTask.code, 'not_found');
const blocked = await silent(() => blockTask({ taskId: 'task-02', reason: 'because', root: dir }));
assert.deepEqual([blocked.ok, blocked.reason], [true, 'because']);
assert.equal(statusOf(dir, 'task-02'), 'blocked');

// The CLI wrappers still print and set the exit code.
const savedCode = process.exitCode;
const errors = [];
const savedError = console.error;
console.error = (...args) => errors.push(args.join(' '));
process.exitCode = 0;
await runTaskStart('nope', dir);
const startCode = process.exitCode;
process.exitCode = 0;
await runTaskBlock('task-02', '', dir);
const blockCode = process.exitCode;
console.error = savedError;
process.exitCode = savedCode;
assert.equal(startCode, 1);
assert.equal(blockCode, 1);
assert.ok(errors.some((l) => l.includes('Task [nope] not found')), 'start prints the refusal');
assert.ok(errors.some((l) => l.includes('A reason must be provided')), 'block prints the refusal');

console.log('app task use cases ok');
