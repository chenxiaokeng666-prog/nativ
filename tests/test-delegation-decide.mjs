// An active owner delegation lets the PM decide held plan changes and release blocked tasks.
import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decidePlanChange, mutateChanges, proposePlanChange } from '../dist/core/plan-changes.js';
import { grantDelegation, revokeDelegation } from '../dist/core/delegation.js';
import { mutateLedger } from '../dist/governor/store.js';
import { MAX_GATE_ATTEMPTS } from '../dist/core/attempts.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'delegation-decide-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['src/a.ts'], status: 'pending', verificationCommand: 'true && true', notes: '',
});
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{
    id: 'm1', name: 'M', status: 'in_progress',
    tasks: [task('t1'), { ...task('t2'), status: 'blocked' }],
  }],
}));
const pm = { kind: 'agent', role: 'pm', provider: 'p', model: 'm' };
const propose = (taskId, extra) => proposePlanChange(root, {
  taskId, reason: 'r', proposer: { role: 'pm', agentId: 'pm' }, ...extra,
});
const hold = (id) => mutateChanges(root, (records) => {
  records.find((r) => r.id === id).review = {
    id: 'r1', at: 'now', role: 'architect', model: 'o', verdict: 'human',
    reason: 'unclear-answer', held: true,
  };
  return [null, true];
});

const held = propose('t1', { addTargetFiles: ['src/b.ts'] });
hold(held.id);
const refused = decidePlanChange(root, held.id, 'approved', { decider: pm });
assert.match(refused.message, /held for the owner/);

grantDelegation(root, { by: 'owner', scope: ['lesson'] });
assert.match(decidePlanChange(root, held.id, 'approved', { decider: pm }).message, /held/);

const rec = grantDelegation(root, { by: 'owner', scope: ['plan-change'] });
const done = decidePlanChange(root, held.id, 'approved', { decider: pm });
assert.equal(done.status, 'approved');
assert.equal(done.decider.kind, 'agent');
assert.equal(done.decider.role, 'pm');
assert.equal(done.decider.delegationId, rec.id);

mutateLedger(root, (ledger) => {
  ledger.t2 = { consecutiveFailures: 0, lastFailureTime: '', patchCount: 0, verifyFailures: MAX_GATE_ATTEMPTS };
});
const release = propose('t2', { release: true });
const noScope = decidePlanChange(root, release.id, 'approved', { decider: pm });
assert.match(noScope.message, /used its attempts/);

grantDelegation(root, { by: 'owner', scope: ['plan-change', 'release-blocked-task'] });
const out = decidePlanChange(root, release.id, 'approved', { decider: pm });
assert.equal(out.status, 'approved');
assert.ok(out.decider.delegationId);

const other = propose('t1', { addTargetFiles: ['src/c.ts'] });
hold(other.id);
revokeDelegation(root);
assert.match(decidePlanChange(root, other.id, 'approved', { decider: pm }).message, /held/);
console.log('delegation decide ok');
