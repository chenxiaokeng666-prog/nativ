import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { planStore } from '../src/modules/plan/index.ts';

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: 'true', ...extra,
});

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-store-'));
  fs.mkdirSync(path.join(root, '.ai'));
  const plan = {
    version: '1', projectName: 'p', lastUpdated: '', overallStatus: 'pending', activeMilestoneId: 'm1',
    milestones: [
      { id: 'm1', name: 'one', status: 'pending', tasks: [task('t1', { notes: 'keep' }), task('t2')] },
      { id: 'm2', name: 'two', status: 'pending', tasks: [task('t3')] },
    ],
  };
  fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
  return root;
}

const read = (root) => JSON.parse(fs.readFileSync(planStore.planStorePath(root), 'utf8'));
const get = (root, id) => planStore.findTask(read(root), id).task;

const root = project();
assert.equal(planStore.planStorePath(root), path.join(fs.realpathSync(root), '.ai', 'master_plan.json'));

let r = await planStore.addTask(root, 'm2', task('t4'));
assert.ok(r.ok);
assert.equal(read(root).milestones[1].tasks.length, 2);
r = await planStore.addTask(root, 'm2', task('t4'));
assert.equal(r.ok, false);
r = await planStore.addTask(root, 'nope', task('t5'));
assert.equal(r.ok, false);

r = await planStore.claim(root, 't1', 'agent-a');
assert.ok(r.ok);
let plan = read(root);
assert.equal(get(root, 't1').status, 'in_progress');
assert.equal(get(root, 't1').claimedBy, 'agent-a');
assert.ok(get(root, 't1').claimedAt);
assert.equal(plan.overallStatus, 'in_progress');
assert.equal(plan.milestones[0].status, 'in_progress');

// A resume without an agent keeps the claimant.
await planStore.claim(root, 't1');
assert.equal(get(root, 't1').claimedBy, 'agent-a');

r = await planStore.complete(root, 't1');
assert.ok(r.ok);
assert.equal(r.value.milestoneSettled, false);
assert.equal(get(root, 't1').status, 'completed');
assert.equal(get(root, 't1').notes, 'keep');
assert.equal(get(root, 't1').claimedBy, undefined);
assert.equal(get(root, 't1').claimedAt, undefined);

r = await planStore.block(root, 't2', '  stuck  ');
assert.equal(get(root, 't2').status, 'blocked');
assert.equal(get(root, 't2').notes, 'stuck');

r = await planStore.release(root, 't2');
assert.equal(r.ok, false);
await planStore.claim(root, 't2', 'agent-b');
r = await planStore.release(root, 't2');
assert.ok(r.ok);
assert.equal(get(root, 't2').status, 'pending');
assert.equal(get(root, 't2').claimedBy, undefined);

await planStore.claim(root, 't2');
r = await planStore.complete(root, 't2', 'done');
assert.equal(r.value.milestoneSettled, true);
assert.equal(r.value.next.id, 'm2');
plan = read(root);
assert.equal(plan.milestones[0].status, 'completed');
assert.equal(plan.activeMilestoneId, 'm2');
assert.equal(get(root, 't2').notes, 'done');

r = await planStore.complete(root, 'missing');
assert.equal(r.ok, false);

// A refused edit writes nothing.
const before = fs.readFileSync(planStore.planStorePath(root), 'utf8');
r = await planStore.edit(root, (p) => { p.projectName = 'x'; return 'no'; });
assert.deepEqual(r, { ok: false, reason: 'no' });
assert.equal(fs.readFileSync(planStore.planStorePath(root), 'utf8'), before);
r = await planStore.edit(root, (p) => { p.projectName = 'x'; return null; });
assert.equal(read(root).projectName, 'x');

const info = {
  summary: 's', commit: null, check: 'c', archivedAt: 'now', taskCount: 2, taskIds: ['t1', 't2'],
};
r = await planStore.archive(root, 'm1', info);
assert.ok(r.ok);
assert.deepEqual(read(root).milestones[0].tasks, []);
assert.equal(read(root).milestones[0].archived.summary, 's');
r = await planStore.archive(root, 'm1', info);
assert.equal(r.ok, false);

assert.equal(planStore.undo(root, () => 'refused'), 'refused');
assert.equal(planStore.undo(root, (p) => { p.projectName = 'p'; return null; }), null);
assert.equal(read(root).projectName, 'p');

const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-store-none-'));
assert.equal(planStore.undo(empty, () => null), 'The plan cannot be read.');

console.log('plan-store: ok');

// A byte-order-mark prefixed plan still reads.
const bomRoot = project();
const bomFile = planStore.planStorePath(bomRoot);
fs.writeFileSync(bomFile, '\uFEFF' + fs.readFileSync(bomFile, 'utf8'));
assert.equal(planStore.readPlan(bomRoot).projectName, 'p');
