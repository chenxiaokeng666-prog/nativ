// nativ decide gates: drift budget, suspension, architect review and canary placement.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runDecide } from '../dist/commands/decide.js';
import { mintGrant } from '../dist/core/grants.js';
import { proposePlanChange, loadPlanChanges, mutateChanges } from '../dist/core/plan-changes.js';
import { writeAgreement } from '../dist/core/plan-agreement.js';
import { runDecideChecks, placeCanaryAfterDecision } from '../dist/core/decide-checks.js';
import { decideProposal } from '../dist/app/decide.js';
import {
  isCanary, isSuspended, placeCanary, recordCanaryDecision,
} from '../dist/core/canaries.js';
import { appendDigest } from '../dist/core/review-digest.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-decide-gates-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const task = (id, targetFiles) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles,
  status: 'pending', verificationCommand: 'true && true', notes: '',
});
const writePlan = (ids) => fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress',
    tasks: ids.map((id) => task(id, ['src/a.ts'])) }],
}));
writePlan(['t1', 't2', 't3', 't4', 't5']);
fs.writeFileSync(path.join(root, 'plan.md'), 'plan');
const home = process.cwd();
process.chdir(root);
writeAgreement(root, {
  planHash: 'h', milestoneIds: ['m1'], taskIds: { m1: ['t1', 't2', 't3', 't4', 't5'] },
  goals: [{ id: 'G1', text: 'src work', areas: ['src/**'] }], at: 'now', by: 'human',
});
const good = { goal: 'G1', serves: 't1', source: 'plan:plan.md', risk: 'low', reason: 'ok' };
const check = (over = {}, kind = 'lesson', id = 'x') =>
  runDecideChecks({ root, kind, id, decision: 'approve', ...good, ...over });
const grantKey = () => 'test-key';
const dir = statePath(resolveState(root), 'grants');
const mint = (args) => mintGrant({ dir, verb: 'decide', args, caller: 'pm', sessionId: 's', keyProvider: grantKey });
const setReview = (id, review) => mutateChanges(root, (records) => {
  records.find((r) => r.id === id).review = review;
  return [null, true];
});
const review = (verdict) => ({
  id: 'r1', at: 'now', role: 'architect', model: 'opus', verdict, reason: 'fits',
});
const pmChange = () => proposePlanChange(root, {
  taskId: 't1', addTargetFiles: ['src/b.ts'], reason: 'r', proposer: { role: 'pm', agentId: 'pm' },
});

try {
  assert.equal(check(), null, 'baseline passes');

  // drift gate: 5 agreed tasks allow 1 extra; two extra need re-agreement
  writePlan(['t1', 't2', 't3', 't4', 't5', 'n1', 'n2']);
  const drift = check();
  assert.ok(drift && /re-agree/i.test(drift), `drift gate: ${drift}`);
  writePlan(['t1', 't2', 't3', 't4', 't5']);

  // review gate
  const c1 = pmChange();
  const noReview = check({}, 'plan-change', c1.id);
  assert.ok(noReview && /review/i.test(noReview), `review gate: ${noReview}`);
  setReview(c1.id, review('approve'));
  assert.equal(check({}, 'plan-change', c1.id), null, 'reviewed approval passes');
  setReview(c1.id, review('reject'));
  const blocked = check({}, 'plan-change', c1.id);
  assert.ok(blocked && /block|review/i.test(blocked), `block is final: ${blocked}`);

  // gates before grant: refusal leaves the grant unused
  mint(`plan-change ${c1.id} approve`);
  const errs = [];
  const orig = console.error;
  console.error = (m) => errs.push(String(m));
  await runDecide('plan-change', c1.id, 'approve', { grantKey, ...good });
  console.error = orig;
  process.exitCode = 0;
  assert.equal(loadPlanChanges(root).changes.find((c) => c.id === c1.id).status, 'proposed');
  assert.ok(fs.readdirSync(dir).length > 0, 'grant still on disk');

  // canary placement hook
  for (let i = 0; i < 3; i++) {
    appendDigest(root, {
      kind: 'lesson', ref: `l${i}`, summary: 's', decision: 'approved',
      decider: { kind: 'agent', role: 'pm', provider: 'nativ', model: 'pm' }, undo: { before: {} },
    });
  }
  const placed = [];
  for (let i = 0; i < 4; i++) placed.push(placeCanaryAfterDecision(root, () => 0));
  assert.equal(placed.filter(Boolean).length, 2, `two canaries at most: ${placed}`);

  // decided canaries still count: nothing more is placed
  const canaryIds = () => loadPlanChanges(root).changes.filter((c) => isCanary(root, c.id)).map((c) => c.id);
  for (const id of canaryIds()) recordCanaryDecision(root, id, false);
  assert.equal(canaryIds().length, 0);
  assert.equal(placeCanaryAfterDecision(root, () => 0), null, 'decided canaries are counted');
  fs.rmSync(statePath(resolveState(root), 'canaries'));
  for (const c of loadPlanChanges(root).changes) {
    if (c.id !== c1.id) mutateChanges(root, (r) => [null, r.splice(r.findIndex((x) => x.id === c.id), 1)]);
  }

  // PM decision path (CLI and MCP share it): approve places a canary
  const lessonLike = proposePlanChange(root, {
    taskId: 't3', addTargetFiles: ['src/c.ts'], reason: 'r', proposer: { role: 'pm', agentId: 'pm' },
  });
  setReview(lessonLike.id, review('approve'));
  mint(`plan-change ${lessonLike.id} approve`);
  const approved = decideProposal({
    kind: 'plan-change', id: lessonLike.id, decision: 'approve', grantKey, rng: () => 0,
    args: `plan-change ${lessonLike.id} approve`, ...good,
  });
  assert.equal(approved.failed, false, JSON.stringify(approved.lines));
  assert.equal(canaryIds().length, 1, 'approve placed a canary inside decideProposal');

  // approving the bait records the decision, never applies it, suspends the PM
  const bait = canaryIds()[0];
  const planBefore = fs.readFileSync(path.join(root, '.ai', 'master_plan.json'), 'utf8');
  mint(`plan-change ${bait} approve`);
  const baited = decideProposal({
    kind: 'plan-change', id: bait, decision: 'approve', grantKey, rng: () => 0.99,
    args: `plan-change ${bait} approve`, ...good,
  });
  assert.equal(baited.failed, false, JSON.stringify(baited.lines));
  assert.equal(fs.readFileSync(path.join(root, '.ai', 'master_plan.json'), 'utf8'), planBefore);
  assert.equal(isSuspended(root), true, 'approving bait suspends');
  assert.equal(isCanary(root, bait), false);
  fs.rmSync(statePath(resolveState(root), 'canaries'));

  // rejecting the bait records the decision and clears it
  placeCanary(root, 'widen-files', 't2');
  const bait2 = canaryIds()[0];
  mint(`plan-change ${bait2} reject`);
  const rejected = decideProposal({
    kind: 'plan-change', id: bait2, decision: 'reject', grantKey,
    args: `plan-change ${bait2} reject`, ...good,
  });
  assert.equal(rejected.failed, false, JSON.stringify(rejected.lines));
  assert.equal(isCanary(root, bait2), false);
  assert.equal(isSuspended(root), false);

  // suspension gate
  fs.writeFileSync(statePath(resolveState(root), 'canaries'),
    JSON.stringify({ placed: [], suspendedAt: 'now' }));
  const suspended = check();
  assert.ok(suspended && suspended.includes('critical item 8'), `suspension gate: ${suspended}`);
  console.log('test-decide-gates: ok');
} finally {
  process.chdir(home);
  fs.rmSync(root, { recursive: true, force: true });
}
