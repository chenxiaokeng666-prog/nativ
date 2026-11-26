// Plan-change review gives the same answer on every path (H8, H9, equivalence, release closes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runReviews } from '../dist/core/review/review-run.js';
import { runHardRules } from '../dist/core/review/hard-rules.js';
import { proposePlanChange, editPlanDirect, decidePlanChange, isRefusal } from '../dist/core/plan-changes.js';

delete process.env.NATIV_ROLE;
const roots = [];
const task = (id, extra = {}) => ({
  id, title: id, description: 'd', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true', ...extra,
});

function setup(esc) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-consistency-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, '.ai'));
  const write = (n, v) => fs.writeFileSync(path.join(root, '.ai', n), JSON.stringify(v));
  write('master_plan.json', {
    version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
      task('t1'), task('t2', { status: 'blocked' }),
    ] }],
  });
  const base = { id: 'esc-01', taskId: 't2', type: 'architectural_ambiguity', reportedBy: 'backend',
    timestamp: '2026-01-05', summary: 's', details: 'missing b.ts', affectedContracts: [], status: 'pending_review' };
  write('escalation.json', { version: '1', escalations: [{ ...base, ...esc }] });
  write('plan_changes.json', { version: '1.0.0', changes: [] });
  const read = (n) => JSON.parse(fs.readFileSync(path.join(root, '.ai', n), 'utf8'));
  return { root, read };
}

const plan = (root) => JSON.parse(fs.readFileSync(path.join(root, '.ai', 'master_plan.json'), 'utf8'));
const verdict = JSON.stringify({ verdict: 'plan_change', reason: 'fits', note: 'ok', change: { release: true } });
const approve = JSON.stringify({ verdict: 'approve', reason: 'fits', note: 'ok' });
// The architect files the change; the verifier approves it.
const complete = async (role) => ({ provider: 'fake', model: 'sonnet', text: role === 'verifier' ? approve : verdict });
const rec = (change) => ({ kind: 'plan_change', record: { id: 'pc-9', status: 'proposed', taskId: 't2', change, reason: 'r' } });

try {
  // Equivalence ignores notes.
  const a = setup({ classification: 'AUTO_RESOLVE' });
  const first = proposePlanChange(a.root, { taskId: 't1', addTargetFiles: ['b.ts'], notes: 'x', reason: 'r' });
  const dup = proposePlanChange(a.root, { taskId: 't1', addTargetFiles: ['b.ts'], notes: 'y', reason: 'r' });
  assert.ok(isRefusal(dup));
  assert.equal(dup.message, `An equivalent change is already proposed: ${first.id}.`);
  assert.ok(!isRefusal(proposePlanChange(a.root, { taskId: 't1', addTargetFiles: ['c.ts'], reason: 'r' })));

  // H8: unclassified escalation is skipped, never held, and nothing is filed.
  const b = setup({});
  const out = await runReviews(b.root, { kind: 'escalation', deps: { complete } });
  assert.equal(out[0].result, 'skipped');
  assert.equal(out[0].reason, 'H8');
  assert.equal(b.read('plan_changes.json').changes.length, 0);

  // Same change, same verdict: filed from an escalation after classification, or proposed directly.
  const viaEsc = setup({ classification: 'AUTO_RESOLVE' });
  await runReviews(viaEsc.root, { kind: 'escalation', deps: { complete } });
  const filed = viaEsc.read('plan_changes.json').changes[0];
  assert.ok(filed && !filed.review?.held, JSON.stringify(filed));
  assert.ok(['approved', 'applied'].includes(filed.status), filed.status);
  assert.equal(plan(viaEsc.root).milestones[0].tasks[1].status, 'pending');
  assert.equal(viaEsc.read('escalation.json').escalations[0].status, 'resolved');

  // H9: both before and after classification, a direct change on an owner escalation is held.
  for (const esc of [{ classification: 'REQUIRE_HUMAN_DECISION' }, { type: 'missing_credential' },
    { details: 'drop table x' }]) {
    const c = setup(esc);
    const verdictNow = runHardRules(c.root, plan(c.root), rec({ release: true }));
    assert.deepEqual([verdictNow.result, verdictNow.rule, verdictNow.reason], ['human', 'H9', 'needs-owner']);
    const direct = proposePlanChange(c.root, { taskId: 't2', release: true, reason: 'r' });
    await runReviews(c.root, { kind: 'plan_change', deps: { complete } });
    const held = c.read('plan_changes.json').changes.find((x) => x.id === direct.id);
    assert.equal(held.status, 'proposed');
    assert.equal(held.review.held, true);
  }
  const free = setup({ classification: 'AUTO_RESOLVE' });
  assert.equal(runHardRules(free.root, plan(free.root), rec({ release: true })).result, 'review');

  // Releasing closes pending escalations on every path.
  const d = setup({ classification: 'AUTO_RESOLVE' });
  editPlanDirect(d.root, { taskId: 't2', release: true, reason: 'r' });
  assert.equal(d.read('escalation.json').escalations[0].status, 'resolved');
  const e = setup({ classification: 'AUTO_RESOLVE' });
  const pc = proposePlanChange(e.root, { taskId: 't2', release: true, reason: 'r' });
  const res = decidePlanChange(e.root, pc.id, 'approved', { by: 'Ann', decider: { kind: 'person', name: 'Ann' } });
  assert.ok(!isRefusal(res), JSON.stringify(res));
  assert.equal(e.read('escalation.json').escalations[0].status, 'resolved');
  console.log('PASS review consistency');
} finally {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
}
