// Undo of review digest entries: each kind restores its record or refuses on live state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { undoDigestEntry } from '../dist/core/review/undo.js';
import { appendDigest, getDigestEntry } from '../dist/core/review-digest.js';
(await import('../dist/modules/contracts/index.js')).registerContractUndo();

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-undo-'));
const ai = (n) => path.join(root, '.ai', n);
fs.mkdirSync(path.join(root, '.ai'));
const write = (n, v) => fs.writeFileSync(ai(n), JSON.stringify(v));
const read = (n) => JSON.parse(fs.readFileSync(ai(n), 'utf8'));
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const person = { kind: 'person', name: 'Ann', via: 'cli' };
const add = (kind, ref, decision, before, taskId) => appendDigest(root, {
  kind, ref, taskId, summary: 's', decision, decider: person, undo: { before },
}).value;

try {
  write('master_plan.json', {
    version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress',
    activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
      task('t1', { dependencies: ['t2'], notes: 'new', targetFiles: ['a.ts', 'b.ts'] }),
      task('t2'), task('t3', { status: 'in_progress' }), task('t4', { status: 'blocked' }),
    ] }],
  });
  write('learnings.json', { version: '1.0.0', learnings: [
    { id: 'learn-01', status: 'approved', insight: 'x', createdAt: 'x', decider: person, decidedBy: 'Ann' },
    { id: 'learn-02', status: 'proposed', insight: 'y', createdAt: 'x' },
  ] });
  const l1 = add('lesson', 'learn-01', 'approved', {});
  assert.equal(undoDigestEntry(root, l1.id, 'Ann').ok, true);
  const learn = read('learnings.json').learnings[0];
  assert.equal(learn.status, 'proposed');
  assert.equal(learn.review.held, true);
  assert.equal(learn.decider, undefined);
  assert.equal(getDigestEntry(root, l1.id).value.undo.status, 'undone');
  assert.equal(undoDigestEntry(root, l1.id).ok, false);

  const l2 = add('lesson', 'learn-02', 'approved', {});
  assert.match(undoDigestEntry(root, l2.id).error, /proposed now/);

  write('plan_changes.json', { version: '1.0.0', changes: [
    { id: 'pc-01', status: 'approved', taskId: 't1', reason: 'r', createdAt: 'x',
      change: { addDependencies: ['t2'], addTargetFiles: ['b.ts'], notes: 'new' } },
    { id: 'pc-02', status: 'approved', taskId: 't3', reason: 'r', createdAt: 'x',
      change: { addDependencies: ['t2'] } },
    { id: 'pc-03', status: 'approved', taskId: 't4', reason: 'r', createdAt: 'x', change: { release: true } },
  ] });
  const p1 = add('plan_change', 'pc-01', 'approved', { notes: 'old' });
  assert.equal(undoDigestEntry(root, p1.id).ok, true);
  const t1 = read('master_plan.json').milestones[0].tasks[0];
  assert.deepEqual([t1.dependencies, t1.targetFiles, t1.notes], [[], ['a.ts'], 'old']);
  assert.equal(read('plan_changes.json').changes[0].status, 'proposed');
  assert.equal(read('plan_changes.json').changes[0].review.held, true);

  const p2 = add('plan_change', 'pc-02', 'approved', {});
  assert.match(undoDigestEntry(root, p2.id).error, /in_progress/);
  const p3 = add('plan_change', 'pc-03', 'approved', { notes: 'was' });
  assert.match(undoDigestEntry(root, p3.id).error, /not pending/);

  write('code_style.json', { decisions: [{ rule: 'r1', status: 'nativ', decidedAt: 'd', decidedBy: 'Ann' }] });
  const s1 = add('style', 'r1', 'applied', { applied: 'codebase' });
  assert.match(undoDigestEntry(root, s1.id).error, /settled again/);
  const s2 = add('style', 'r1', 'applied', { applied: 'nativ' });
  assert.equal(undoDigestEntry(root, s2.id).ok, true);
  assert.equal(read('code_style.json').decisions[0].status, 'pending');

  write('db_schema.json', { users: { columns: { phone: 'text' } } });
  write('escalation.json', { version: '1', escalations: [
    { id: 'esc-01', taskId: 't4', status: 'resolved', resolvedAt: 'x' },
    { id: 'esc-02', taskId: 't3', status: 'resolved' },
  ] });
  const e1 = add('escalation', 'esc-01', 'applied',
    { target: 'db_schema', path: 'users.columns.phone', op: 'ADD', applied: 'text' }, 't4');
  assert.equal(undoDigestEntry(root, e1.id).ok, true);
  assert.equal(read('db_schema.json').users.columns.phone, undefined);
  assert.equal(read('escalation.json').escalations[0].status, 'pending_review');
  const e2 = add('escalation', 'esc-02', 'applied',
    { target: 'db_schema', path: 'users.columns.id', op: 'ADD' }, 't3');
  assert.match(undoDigestEntry(root, e2.id).error, /in_progress/);

  const a1 = add('task_add', 't2', 'applied', {});
  assert.equal(undoDigestEntry(root, a1.id).ok, true);
  const t2 = read('master_plan.json').milestones[0].tasks[1];
  assert.equal(t2.status, 'dropped');
  assert.match(t2.drop.reason, /Undone by the owner/);
  const a2 = add('task_add', 't3', 'applied', {});
  assert.match(undoDigestEntry(root, a2.id).error, /not pending/);
  console.log('review undo ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
