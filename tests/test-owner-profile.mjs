// Owner decision profile in shadow mode: prediction from history, sample floor, agreement rate,
// and a held item handled the same with and without the log.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  predictDecision, ownerAgreement, readShadow, shadowLogPath, renderOwnerAgreement,
} from '../dist/core/owner-profile.js';
import { proposePlanChange, decidePlanChange, loadPlanChanges, isRefusal } from '../dist/core/plan-changes.js';
import { renderOwnerShadow } from '../dist/core/scorecard/pm-score.js';

const item = { kind: 'plan_change', area: 'src/core', proposer: 'architect' };
const past = (n, decision) => Array.from({ length: n }, () => ({ ...item, decision }));

// prediction from history
const p = predictDecision(item, [...past(4, 'approve'), ...past(1, 'reject')]);
assert.equal(p.predicted, 'approve');
assert.match(p.reason, /4 of 5/);
assert.equal(predictDecision(item, past(5, 'reject')).predicted, 'reject');
const other = [...past(3, 'approve'), ...past(3, 'approve').map((x) => ({ ...x, proposer: 'pm' }))];
assert.equal(predictDecision(item, other), null);
console.log('ok prediction from history');

// no prediction under 5 similar samples
assert.equal(predictDecision(item, past(4, 'approve')), null);
assert.equal(predictDecision(item, []), null);
console.log('ok no prediction under 5 samples');

// agreement rate
const at = 'x';
const entries = [
  { type: 'predict', id: 'a', at, item, prediction: { predicted: 'approve', reason: 'r' } },
  { type: 'predict', id: 'b', at, item, prediction: { predicted: 'approve', reason: 'r' } },
  { type: 'predict', id: 'c', at, item, prediction: null },
  { type: 'predict', id: 'd', at, item, prediction: { predicted: 'reject', reason: 'r' } },
  { type: 'decide', id: 'a', at, actual: 'approve' },
  { type: 'decide', id: 'b', at, actual: 'reject' },
  { type: 'decide', id: 'c', at, actual: 'approve' },
];
const agree = ownerAgreement(entries);
assert.deepEqual(agree, { decided: 2, matches: 1, rate: 0.5, noPrediction: 1 });
assert.match(renderOwnerAgreement(agree), /50% \(1 of 2 decided\).*1 with no prediction/);
assert.match(renderOwnerShadow(entries), /agreement 50%/);
console.log('ok agreement rate');

// a held item is handled the same with and without the log
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true', notes: '',
});

function fixture(blockLog) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-owner-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'Now', status: 'in_progress', tasks: [task('task-01')] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  if (blockLog) fs.mkdirSync(shadowLogPath(dir), { recursive: true });
  return dir;
}

const person = { kind: 'person', name: 'owner', via: 'cli' };
function run(dir) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const c = proposePlanChange(dir, {
      taskId: 'task-01',
      notes: `n${i}`,
      reason: 'r',
      proposer: { role: 'architect' },
    });
    assert.ok(!isRefusal(c), JSON.stringify(c));
    const d = decidePlanChange(dir, c.id, i === 5 ? 'rejected' : 'approved', { decider: person });
    assert.ok(!isRefusal(d), JSON.stringify(d));
    out.push(d);
  }
  const strip = ({ createdAt, decidedAt, ...rest }) => rest;
  return loadPlanChanges(dir).changes.map(strip);
}

const logged = fixture(false);
const blocked = fixture(true);
const quiet = console.error;
console.error = () => {};
const withLog = run(logged);
const withoutLog = run(blocked);
console.error = quiet;
assert.deepEqual(withLog, withoutLog);
const shadow = readShadow(logged);
const predicts = shadow.filter((e) => e.type === 'predict');
assert.equal(predicts.length, 6);
assert.equal(predicts.slice(0, 5).every((e) => e.prediction === null), true);
assert.equal(predicts[5].prediction.predicted, 'approve');
assert.equal(shadow.filter((e) => e.type === 'decide').length, 6);
assert.equal(ownerAgreement(shadow).decided, 1);
assert.equal(ownerAgreement(shadow).matches, 0);
console.log('ok held item handled identically with and without the log');
