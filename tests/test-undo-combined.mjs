// Undo of a release combined with dependency, file or notes edits restores every part.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editPlanDirect, isRefusal } from '../dist/core/plan-changes.js';
import { appendDigest, listDigest } from '../dist/core/review-digest.js';
import { undoDigestEntry } from '../dist/core/review/undo.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-undo-comb-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const changesFile = path.join(root, '.ai', 'plan_changes.json');
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const blocked = () => task('t1', { status: 'blocked', notes: 'stuck', dependencies: ['t3'] });
const writePlan = () => fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [blocked(), task('t2'), task('t3')] }],
}));
const t1 = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks[0];
const cases = [
  { addDependencies: ['t2'] },
  { addTargetFiles: ['b.ts'] },
  { notes: 'fresh' },
];
const saved = { ...process.env };
try {
  delete process.env.NATIV_RUN_ID;
  process.env.NATIV_AGENT_ID = 'me';
  for (const extra of cases) {
    writePlan();
    const start = t1();
    const out = editPlanDirect(root, { taskId: 't1', release: true, reason: 'r', ...extra });
    assert.equal(isRefusal(out), false);
    assert.equal(t1().status, 'pending');
    const entry = listDigest(root, {}).value.entries.find((e) => e.ref === out.id);
    assert.equal(undoDigestEntry(root, entry.id, 'Ann').ok, true);
    assert.deepEqual(t1(), start);
  }

  writePlan();
  const rec = (change) => ({ id: 'pc-9', status: 'approved', taskId: 't1', reason: 'r', createdAt: 'x', change });
  const before = { notes: 'stuck', targetFiles: ['a.ts'], dependencies: ['t3'] };
  for (const extra of cases) {
    writePlan();
    const start = t1();
    const change = { release: true, ...extra };
    fs.writeFileSync(changesFile, JSON.stringify({ version: '1.0.0', changes: [rec(change)] }));
    const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
    const t = plan.milestones[0].tasks[0];
    t.status = 'pending';
    t.dependencies = [...t.dependencies, ...(extra.addDependencies ?? [])];
    t.targetFiles = [...t.targetFiles, ...(extra.addTargetFiles ?? [])];
    t.notes = extra.notes ?? 'Released by plan change pc-9';
    fs.writeFileSync(planFile, JSON.stringify(plan));
    const e = appendDigest(root, {
      kind: 'plan_change', ref: 'pc-9', taskId: 't1', summary: 's', decision: 'approved',
      decider: { kind: 'person', name: 'Ann', via: 'cli' }, undo: { before },
    }).value;
    assert.equal(undoDigestEntry(root, e.id).ok, true);
    assert.deepEqual(t1(), start);
  }
  console.log('undo combined tests passed');
} finally {
  process.env = saved;
  fs.rmSync(root, { recursive: true, force: true });
}
