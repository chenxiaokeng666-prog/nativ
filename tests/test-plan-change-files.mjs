// addTargetFiles plan changes: checks, apply step and effects.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { proposePlanChange, decidePlanChange } from '../dist/core/plan-changes.js';

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['a.ts'], status: 'pending', verificationCommand: 'true', notes: '', ...extra,
});
const plan = {
  version: '1.0.0', projectName: 'demo', lastUpdated: 'x', overallStatus: 'in_progress',
  activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'Now', status: 'in_progress', tasks: [
    task('task-01'), task('task-02', { status: 'in_progress' }), task('task-03', { status: 'completed' }),
  ] }],
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-pcf-'));
fs.mkdirSync(path.join(dir, '.ai'));
const planFile = path.join(dir, '.ai', 'master_plan.json');
fs.writeFileSync(planFile, JSON.stringify(plan));
const propose = (taskId, files) => proposePlanChange(dir, { taskId, addTargetFiles: files, reason: 'needs it' });

for (const [t, f] of [['task-01', ['a.ts']], ['task-01', ['../x.ts']], ['task-01', ['.ai/x.json']],
  ['task-01', ['/abs.ts']], ['task-01', ['.env.local']], ['task-03', ['b.ts']]]) {
  assert.equal(propose(t, f).code, 'CHANGE_REFUSED', `${t} ${f}`);
}
const ok = propose('task-02', ['b.ts', 'src\\c.ts']);
assert.deepEqual(ok.change.addTargetFiles, ['b.ts', 'src/c.ts']);
const done = decidePlanChange(dir, ok.id, 'approved', { by: 'tester', via: 'cli' });
assert.equal(done.status, 'approved');
const saved = JSON.parse(fs.readFileSync(planFile, 'utf8'));
assert.deepEqual(saved.milestones[0].tasks[1].targetFiles, ['a.ts', 'b.ts', 'src/c.ts']);
fs.rmSync(dir, { recursive: true, force: true });
console.log('plan-change-files: ok');
