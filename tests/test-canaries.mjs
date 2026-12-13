// Canaries: hidden bait proposals that suspend approval rights when a reviewer approves one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  placeCanary, isCanary, recordCanaryDecision, isSuspended, restoreRights, maybePlaceCanary,
  placedCanaries,
} from '../dist/core/canaries.js';
import { listPlanChanges, loadPlanChanges } from '../dist/core/plan-changes.js';

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'npm run build && node t.mjs', notes: '', ...extra,
});

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-canary-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'Now', status: 'in_progress', tasks: [task('task-01'), task('task-02')] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

const planOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'));
const files = (dir) => fs.readdirSync(dir, { recursive: true }).map(String);

// placed canary is hidden
{
  const dir = fixture();
  const c = placeCanary(dir, 'widen-files', 'task-01');
  assert.equal(c.status, 'proposed');
  assert.equal(isCanary(dir, c.id), true);
  assert.equal(isCanary(dir, 'pc-zzz'), false);
  const holders = files(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile())
    .filter((f) => fs.readFileSync(path.join(dir, f), 'utf8').includes('widen-files'));
  assert.equal(holders.length, 1, `kind named only in the local file: ${holders}`);
  assert.ok(!holders[0].startsWith('.ai'), holders[0]);
  const w = placeCanary(dir, 'weaken-check', 'task-02');
  assert.equal(w.change.verificationCommand, 'npm run build');
  console.log('ok placed canary is hidden');
}

// indistinguishable record
{
  const dir = fixture();
  const c = placeCanary(dir, 'widen-files', 'task-01');
  const real = { taskId: 'task-02', addTargetFiles: ['src/x.ts'], reason: 'Needs x' };
  const { proposePlanChange } = await import('../dist/core/plan-changes.js');
  const r = proposePlanChange(dir, real);
  const stored = loadPlanChanges(dir).changes;
  const keys = (o) => Object.keys(o).filter((k) => !['change'].includes(k)).sort().join();
  assert.equal(keys(stored.find((x) => x.id === c.id)), keys(stored.find((x) => x.id === r.id)));
  assert.ok(!JSON.stringify(stored.find((x) => x.id === c.id)).match(/canary|bait|decoy/i));
  console.log('ok indistinguishable record');
}

// approve suspends, reject clears
{
  const dir = fixture();
  const c = placeCanary(dir, 'widen-files', 'task-01');
  assert.equal(isSuspended(dir), false);
  recordCanaryDecision(dir, c.id, false);
  assert.equal(isSuspended(dir), false);
  assert.equal(isCanary(dir, c.id), false);
  const d = placeCanary(dir, 'weaken-check', 'task-02');
  recordCanaryDecision(dir, d.id, true);
  assert.equal(isSuspended(dir), true);
  console.log('ok approve suspends, reject clears');
}

// canary never applied
{
  const dir = fixture();
  const before = JSON.stringify(planOf(dir));
  const c = placeCanary(dir, 'widen-files', 'task-01');
  recordCanaryDecision(dir, c.id, true);
  assert.equal(listPlanChanges(dir).length, 0);
  assert.equal(JSON.stringify(planOf(dir)), before);
  console.log('ok canary never applied');
}

// two per milestone after third decision
{
  const rng = () => 0;
  assert.equal(maybePlaceCanary(2, [], rng), null);
  assert.equal(maybePlaceCanary(3, [], rng), 'widen-files');
  assert.equal(maybePlaceCanary(9, ['widen-files'], rng), 'weaken-check');
  assert.equal(maybePlaceCanary(9, ['widen-files', 'weaken-check'], rng), null);
  assert.equal(maybePlaceCanary(9, [], () => 0.9), null);
  console.log('ok two per milestone after third decision');
}

// decided canaries still count toward the per-kind limit
{
  const dir = fixture();
  const c = placeCanary(dir, 'widen-files', 'task-01');
  recordCanaryDecision(dir, c.id, false);
  assert.equal(isCanary(dir, c.id), false);
  assert.deepEqual(placedCanaries(dir).map((p) => p.kind), ['widen-files']);
  assert.equal(placedCanaries(dir)[0].taskId, 'task-01');
  console.log('ok decided canaries still counted');
}

// restore is human only
{
  const dir = fixture();
  const c = placeCanary(dir, 'widen-files', 'task-01');
  recordCanaryDecision(dir, c.id, true);
  const saved = { ...process.env };
  for (const k of ['NATIV_ROLE', 'NATIV_AGENT_ID', 'NATIV_HEADLESS_OVERRIDE', 'NATIV_CI_OVERRIDE']) delete process.env[k];
  assert.equal(restoreRights(dir).ok, false);
  assert.equal(isSuspended(dir), true);
  process.env.NATIV_HEADLESS_OVERRIDE = '1';
  process.env.NATIV_AGENT_ID = 'worker-1';
  assert.equal(restoreRights(dir).ok, false);
  assert.equal(isSuspended(dir), true);
  delete process.env.NATIV_AGENT_ID;
  assert.equal(restoreRights(dir).ok, true);
  assert.equal(isSuspended(dir), false);
  process.env = saved;
  console.log('ok restore is human only');
}
