// Decider and proposer records on lessons, plan changes and style decisions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { proposeLearning, decideLearning, loadLearnings } from '../dist/core/learnings.js';
import { proposePlanChange, decidePlanChange } from '../dist/core/plan-changes.js';
import { deciderLabel, proposerFromEnv } from '../dist/core/decider.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-decider-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true', notes: '',
});
const plan = {
  version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task('t1'), task('t2')] }],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
const agent = { kind: 'agent', role: 'verifier', provider: 'p', model: 'sonnet', reviewId: 'rv-001' };

try {
  assert.equal(deciderLabel(agent), 'verifier agent (sonnet)');
  assert.deepEqual(proposerFromEnv({ NATIV_ROLE: 'backend', NATIV_AGENT_ID: 'w1' }), { role: 'backend', agentId: 'w1' });

  const a = proposeLearning(root, { insight: 'one' });
  const done = decideLearning(root, a.id, 'approved', undefined, undefined, 'Ann');
  assert.deepEqual(done.decider, { kind: 'person', name: 'Ann', via: 'cli' });
  assert.equal(done.decidedBy, 'Ann');

  const b = proposeLearning(root, { insight: 'two' });
  const viaAgent = decideLearning(root, b.id, 'approved', undefined, undefined, undefined, agent);
  assert.equal(viaAgent.decidedVia, 'agent');
  assert.equal(viaAgent.decidedBy, 'verifier agent (sonnet)');

  const c = proposeLearning(root, { insight: 'three' });
  const file = path.join(root, '.ai', 'learnings.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.learnings.find((l) => l.id === c.id).review = { held: true };
  fs.writeFileSync(file, JSON.stringify(doc));
  const refused = decideLearning(root, c.id, 'approved', undefined, undefined, undefined, agent);
  assert.equal(typeof refused, 'string');
  assert.equal(loadLearnings(root).learnings.find((l) => l.id === c.id).status, 'proposed');

  const pc = proposePlanChange(root, { taskId: 't1', notes: 'hello', reason: 'r' });
  const ok = decidePlanChange(root, pc.id, 'approved', { decider: agent });
  assert.equal(ok.decidedVia, 'agent');
  assert.equal(ok.decider.model, 'sonnet');

  const pc2 = proposePlanChange(root, { taskId: 't2', notes: 'x', reason: 'r' });
  const old = decidePlanChange(root, pc2.id, 'rejected', { by: 'Bob', via: 'studio' });
  assert.equal(old.decidedBy, 'Bob');
  assert.equal(old.decidedVia, 'studio');
  console.log('test-decider-records: ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
