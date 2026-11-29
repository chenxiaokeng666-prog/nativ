// nativ plan edit: applied record, digest entry, undo, and the refusals.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editPlanDirect, isRefusal, loadPlanChanges } from '../dist/core/plan-changes.js';
import { recordGateResult } from '../dist/core/attempts.js';
import { listDigest } from '../dist/core/review-digest.js';
import { undoDigestEntry } from '../dist/core/review/undo.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-edit-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const readPlan = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks;
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
    task('t1', { notes: 'old' }), task('t2'), task('t3', { status: 'blocked', notes: 'stuck' }),
    task('t4', { claimedBy: 'me', status: 'in_progress' }), task('t5', { status: 'blocked' }),
  ] }],
}));
const saved = { ...process.env };
try {
  delete process.env.NATIV_RUN_ID;
  process.env.NATIV_AGENT_ID = 'me';
  const ok = editPlanDirect(root, { taskId: 't1', setDependencies: ['t2'], addTargetFiles: ['b.ts'],
    notes: 'new', reason: 'why' });
  assert.equal(isRefusal(ok), false);
  assert.equal(ok.status, 'applied');
  assert.deepEqual(ok.decider.role, 'architect');
  assert.equal(readPlan()[0].dependencies[0], 't2');
  assert.equal(loadPlanChanges(root).changes.length, 1);
  const entry = listDigest(root, {}).value.entries[0];
  assert.equal(entry.decider.claimed, true);
  assert.equal(entry.decision, 'applied');
  assert.equal(undoDigestEntry(root, entry.id, 'Ann').ok, true);
  const back = readPlan()[0];
  assert.deepEqual(back.dependencies, []);
  assert.deepEqual(back.targetFiles, ['a.ts']);
  assert.equal(back.notes, 'old');

  const lim = editPlanDirect(root, { taskId: 't2', verifyTimeoutMs: 600000, reason: 'slow' });
  assert.equal(lim.change.verifyTimeoutMs, 600000);
  assert.equal(readPlan()[1].verifyTimeoutMs, 600000);
  const limEntry = listDigest(root, {}).value.entries[0];
  assert.equal(undoDigestEntry(root, limEntry.id, 'Ann').ok, true);
  assert.equal('verifyTimeoutMs' in readPlan()[1], false);
  const bad = editPlanDirect(root, { taskId: 't2', verifyTimeoutMs: 999, reason: 'r' });
  assert.match(bad.message, /1000 to 3600000/);

  const msg = (input) => editPlanDirect(root, input).message;
  assert.match(msg({ taskId: 't1', notes: 'x' }), /reason/);
  assert.match(msg({ taskId: 't1', release: true, reason: 'r' }), /not blocked/);
  assert.match(msg({ taskId: 't4', notes: 'x', reason: 'r' }), /claimed by you/);
  process.env.NATIV_RUN_ID = 'run-1';
  assert.match(msg({ taskId: 't1', notes: 'x', reason: 'r' }), /queue runner/);
  delete process.env.NATIV_RUN_ID;
  const rel = editPlanDirect(root, { taskId: 't3', release: true, reason: 'r' });
  assert.equal(readPlan()[2].status, 'pending');
  assert.equal(rel.change.release, true);
  for (let i = 0; i < 3; i++) recordGateResult(root, 't5', false);
  assert.match(msg({ taskId: 't5', release: true, reason: 'r' }), /used its attempts/);
  assert.equal(readPlan()[4].status, 'blocked');
  console.log('plan edit tests passed');
} finally {
  process.env = saved;
}
