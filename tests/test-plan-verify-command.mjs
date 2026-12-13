// plan --verify: edit and propose set the command; record, digest, undo, completed refusal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  editPlanDirect, proposePlanChange, decidePlanChange, isRefusal, loadPlanChanges,
} from '../dist/core/plan-changes.js';
import { listDigest } from '../dist/core/review-digest.js';
import { undoDigestEntry } from '../dist/core/review/undo.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-verify-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const tasks = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks;
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
    task('t1'), task('t2'), task('t3', { status: 'completed' }),
  ] }],
}));
try {
  const ok = editPlanDirect(root, { taskId: 't1', verificationCommand: 'npm test', reason: 'why' });
  assert.equal(isRefusal(ok), false);
  assert.equal(ok.change.verificationCommand, 'npm test');
  assert.equal(tasks()[0].verificationCommand, 'npm test');
  assert.equal(loadPlanChanges(root).changes.length, 1);
  const entry = listDigest(root, {}).value.entries[0];
  assert.equal(entry.decision, 'applied');
  assert.equal(undoDigestEntry(root, entry.id, 'Ann').ok, true);
  assert.equal(tasks()[0].verificationCommand, 'true');

  const done = editPlanDirect(root, { taskId: 't3', verificationCommand: 'x', reason: 'why' });
  assert.equal(isRefusal(done), true);
  assert.equal(tasks()[2].verificationCommand, 'true');
  const doneP = proposePlanChange(root, { taskId: 't3', verificationCommand: 'x', reason: 'why' });
  assert.equal(isRefusal(doneP), true);

  const p = proposePlanChange(root, { taskId: 't2', verificationCommand: 'npm run lint', reason: 'why' });
  assert.equal(isRefusal(p), false);
  assert.equal(p.change.verificationCommand, 'npm run lint');
  const d = decidePlanChange(root, p.id, 'approved', { via: 'cli' });
  assert.equal(isRefusal(d), false);
  assert.equal(tasks()[1].verificationCommand, 'npm run lint');

  const e = editPlanDirect(root, { taskId: 't1', verifyTimeoutMs: 5000, reason: 'why' });
  assert.equal(isRefusal(e), false);
  assert.equal(tasks()[0].verifyTimeoutMs, 5000);
  const q = proposePlanChange(root, { taskId: 't2', verifyTimeoutMs: 6000, reason: 'why' });
  assert.equal(isRefusal(q), false);
  console.log('ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
