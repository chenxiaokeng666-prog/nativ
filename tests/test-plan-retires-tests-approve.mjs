// retiresTests in an approved plan change: undo restores the previous list.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { proposePlanChange, changeContent, isRefusal } from '../dist/core/plan-changes.js';
import { listDigest } from '../dist/core/review-digest.js';
import { undoDigestEntry } from '../dist/core/review/undo.js';
import { settle } from '../dist/core/review/review-apply.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-retires-approve-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const tasks = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks;
const byId = (id) => tasks().find((t) => t.id === id);
const writePlan = () => fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
    task('p', { retiresTests: ['tests/old.mjs'] }), task('n'),
  ] }],
}));
const deps = { log: () => {}, complete: async () => { throw new Error('unused'); } };
const decider = { kind: 'person', via: 'cli', name: 'Ann' };

writePlan();
const savedAgent = process.env.NATIV_AGENT_ID;
const savedRun = process.env.NATIV_RUN_ID;
try {
  delete process.env.NATIV_RUN_ID;
  process.env.NATIV_AGENT_ID = 'me';

  const approve = (taskId, retiresTests) => {
    const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
    const rec = proposePlanChange(root, { taskId, retiresTests, reason: 'why' });
    assert.equal(isRefusal(rec), false);
    const ctx = { root, plan, deps, out: [] };
    const outcome = settle(ctx, { kind: 'plan_change', record: rec }, true, decider, changeContent(rec));
    assert.equal(outcome.result, 'approved', outcome.reason);
    return outcome.digestId;
  };
  const undo = (digestId) => {
    assert.equal(undoDigestEntry(root, digestId, 'Ann').ok, true);
  };

  const digestId = approve('p', ['tests/new.mjs']);
  assert.deepEqual(byId('p').retiresTests, ['tests/new.mjs']);
  undo(digestId);
  assert.deepEqual(byId('p').retiresTests, ['tests/old.mjs']);

  const freshId = approve('n', ['tests/a.mjs']);
  assert.deepEqual(byId('n').retiresTests, ['tests/a.mjs']);
  undo(freshId);
  assert.equal('retiresTests' in byId('n'), false);
  assert.ok(listDigest(root, {}).ok);
  console.log('plan retiresTests approve undo ok');
} finally {
  if (savedAgent === undefined) delete process.env.NATIV_AGENT_ID;
  else process.env.NATIV_AGENT_ID = savedAgent;
  if (savedRun !== undefined) process.env.NATIV_RUN_ID = savedRun;
  fs.rmSync(root, { recursive: true, force: true });
}
