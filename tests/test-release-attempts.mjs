import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordGateResult, humanOnlyRelease } from '../dist/core/attempts.js';
import { proposePlanChange, decidePlanChange, editPlanDirect, isRefusal } from '../dist/core/plan-changes.js';

console.log('--- Release resets attempts ---');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-relatt-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'blocked', verificationCommand: 'true',
});
const ids = ['a', 'b', 'c', 'd', 'e'];
const plan = {
  version: '1.0.0', projectName: 'ra', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: ids.map(task) }],
};
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
const fail = (id, n) => { for (let i = 0; i < n; i++) recordGateResult(dir, id, false); };
const propose = (id) => {
  const r = proposePlanChange(dir, { taskId: id, release: true, reason: 'retry' });
  assert.ok(!isRefusal(r), JSON.stringify(r));
  return r.id;
};
try {
  for (const [id, via] of [['a', 'cli'], ['b', 'studio']]) {
    fail(id, 3);
    assert.ok(humanOnlyRelease(dir, id));
    const r = decidePlanChange(dir, propose(id), 'approved', { via });
    assert.equal(r.status, 'approved');
    assert.equal(humanOnlyRelease(dir, id), false, `person release via ${via}`);
  }
  fail('c', 1);
  const agent = { kind: 'agent', role: 'architect', provider: 'cli', model: 'x', claimed: true };
  const r = decidePlanChange(dir, propose('c'), 'approved', { decider: agent });
  assert.equal(r.status, 'approved');
  fail('c', 1);
  fail('c', 1);
  assert.ok(humanOnlyRelease(dir, 'c'), 'agent release kept the count');
  fail('d', 3);
  const e = editPlanDirect(dir, { taskId: 'd', release: true, reason: 'direct' });
  assert.ok(!isRefusal(e) || /attempts/.test(e.message), JSON.stringify(e));
  assert.ok(humanOnlyRelease(dir, 'd'), 'direct edit keeps the count');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('  ✔ only a person release resets the attempt count');
