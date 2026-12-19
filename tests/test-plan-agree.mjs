import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPlanAgree } from '../dist/commands/plan.js';
import { readAgreement, isInsideAgreement } from '../dist/core/plan-agreement.js';

console.log('--- Starting Plan Agree Tests ---');

const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true',
});
const milestone = (id, ids, extra = {}) => ({
  id, name: id, status: 'pending', tasks: ids.map(task), ...extra,
});

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plan-agree-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const archived = milestone('m0', [], {
    status: 'completed',
    archived: { summary: 's', commit: null, check: 'c', archivedAt: 'x', taskCount: 1, taskIds: ['task-0'], file: 'f' },
  });
  const plan = {
    version: '1.0.0', projectName: 'p', status: 'in_progress', activeMilestoneId: 'm1',
    milestones: [archived, milestone('m1', ['task-1', 'task-2']), milestone('m2', ['task-3'])],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

async function capture(fn) {
  const err = [];
  const [log, error] = [console.log, console.error];
  console.log = () => {};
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
  return { err: err.join('\n'), code };
}

const recordFile = (dir) => path.join(dir, '.ai', 'plan_agreement.json');
const saved = process.env.NATIV_HEADLESS_OVERRIDE;
process.env.NATIV_HEADLESS_OVERRIDE = '1';

// agent and headless calls refuse
delete process.env.NATIV_HEADLESS_OVERRIDE;
let dir = makeProject();
let r = await capture(() => runPlanAgree(dir, { yes: true }));
assert.equal(r.code, 1);
assert.ok(!fs.existsSync(recordFile(dir)), 'nothing is written when refused');
process.env.NATIV_HEADLESS_OVERRIDE = '1';

// default all open, --milestone narrows
r = await capture(() => runPlanAgree(dir, { yes: true }));
assert.equal(r.code, 0, r.err);
let rec = readAgreement(dir);
assert.deepEqual(rec.milestoneIds, ['m1', 'm2']);
assert.deepEqual(rec.taskIds, { m1: ['task-1', 'task-2'], m2: ['task-3'] });
assert.match(rec.planHash, /^[0-9a-f]{16,}$/);
assert.deepEqual(rec.goals, []);
assert.ok(rec.at && 'by' in rec);

r = await capture(() => runPlanAgree(dir, { yes: true, milestone: 'm2' }));
rec = readAgreement(dir);
assert.deepEqual(rec.milestoneIds, ['m2'], 're-agree replaces the record');
assert.deepEqual(rec.taskIds, { m2: ['task-3'] });

// inside-agreement check
assert.equal(isInsideAgreement(dir, 'task-3'), true);
assert.equal(isInsideAgreement(dir, 'task-1'), false);
assert.equal(isInsideAgreement(dir, 'task-99'), false);

// fix tasks added after the agreement count through their fixes links
{
  const planFile = path.join(dir, '.ai', 'master_plan.json');
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const fix = (id, target) => ({ ...task(id), fixes: target ? [{ taskId: target, reason: 'defect' }] : undefined });
  const chain = ['task-3', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
  const extra = [
    fix('f1', 'task-3'), fix('f2', 'f1'), fix('f3', 'f2'), fix('f4', 'f3'), fix('f5', 'f4'),
    fix('f6', 'f5'), fix('loopA', 'loopB'), fix('loopB', 'loopA'),
    fix('outside', 'task-1'), fix('plain'),
  ];
  plan.milestones[2].tasks.push(...extra);
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));
  for (const id of chain.slice(0, 6)) assert.equal(isInsideAgreement(dir, id), true, id);
  for (const id of ['f6', 'loopA', 'loopB', 'outside', 'plain']) {
    assert.equal(isInsideAgreement(dir, id), false, id);
  }
}

// unknown or archived ids are refused and the record stays
for (const bad of ['m9', 'm0', 'm2,m9']) {
  r = await capture(() => runPlanAgree(dir, { yes: true, milestone: bad }));
  assert.equal(r.code, 1, bad);
  assert.deepEqual(readAgreement(dir).milestoneIds, ['m2']);
}

// no record
assert.equal(readAgreement(makeProject()), null);

if (saved === undefined) delete process.env.NATIV_HEADLESS_OVERRIDE;
else process.env.NATIV_HEADLESS_OVERRIDE = saved;
console.log('--- Plan Agree Tests Passed ---');
