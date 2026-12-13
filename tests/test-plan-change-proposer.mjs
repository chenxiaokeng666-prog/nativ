// An explicit proposer is stored instead of the environment's, and carries no decider or verdict.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { proposePlanChange } from '../dist/core/plan-changes.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-proposer-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true', notes: '',
});
const plan = {
  version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'Now', status: 'in_progress', tasks: [task('task-01'), task('task-02')] }],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));

process.env.NATIV_ROLE = 'worker';
const explicit = {
  role: 'architect', decider: { kind: 'human' }, review: { verdict: 'approve' }, extra: 'x',
};
const a = proposePlanChange(root, { taskId: 'task-01', notes: 'a', reason: 'r', proposer: explicit });
assert.deepEqual(a.proposer, { role: 'architect' });
assert.equal(a.decider, undefined);
assert.equal(a.review, undefined);
assert.equal(process.env.NATIV_ROLE, 'worker');

const b = proposePlanChange(root, { taskId: 'task-02', notes: 'b', reason: 'r' });
assert.equal(b.proposer.role, 'worker');
fs.rmSync(root, { recursive: true, force: true });
console.log('plan change proposer: ok');
