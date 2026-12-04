// Bulk review: only low-risk items, each through its decision path, undo within 10 minutes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bulkApprove, bulkUndo, isLowRiskChange } from '../dist/core/review/bulk.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-bulk-'));
const ai = (n) => path.join(root, '.ai', n);
fs.mkdirSync(path.join(root, '.ai'));
const write = (n, v) => fs.writeFileSync(ai(n), JSON.stringify(v));
const read = (n) => JSON.parse(fs.readFileSync(ai(n), 'utf8'));
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const change = (id, taskId, body) => ({
  id, status: 'proposed', taskId, change: body, reason: 'r', createdAt: '2026-01-01T00:00:00Z',
});

try {
  write('master_plan.json', {
    version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress',
    activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
      task('t1', { notes: 'old' }), task('t2'), task('t3'),
    ] }],
  });
  write('learnings.json', { version: '1.0.0', learnings: [
    { id: 'learn-01', status: 'proposed', insight: 'x', createdAt: 'x' },
  ] });
  write('plan_changes.json', { version: '1.0.0', changes: [
    change('pc-01', 't1', { notes: 'new' }),
    change('pc-02', 't2', { drop: { reason: 'gone' } }),
    change('pc-03', 't3', { release: true }),
  ] });

  assert.equal(isLowRiskChange(change('a', 't1', { notes: 'n' })), true);
  assert.equal(isLowRiskChange(change('a', 't1', { drop: { reason: 'x' } })), false);
  assert.equal(isLowRiskChange(change('a', 't1', { release: true })), false);
  assert.equal(isLowRiskChange(change('a', 't1', { notes: 'n', addTargetFiles: ['a'] })), false);

  const start = Date.parse('2026-12-04T10:00:00Z');
  const res = bulkApprove(root, undefined, { by: 'Ann', now: () => start });
  assert.deepEqual(res.batch.items.map((i) => i.ref), ['learn-01', 'pc-01']);
  const changes = read('plan_changes.json').changes;
  assert.equal(changes[0].status, 'approved');
  assert.equal(changes[0].decidedVia, 'studio');
  assert.equal(changes[1].status, 'proposed');
  assert.equal(changes[2].status, 'proposed');
  assert.equal(read('learnings.json').learnings[0].decidedVia, 'studio');

  const late = bulkUndo(root, res.batch.id, { now: () => start + 10 * 60 * 1000 + 1 });
  assert.equal(late.code, 'UNDO_EXPIRED');
  assert.equal(bulkUndo(root, 'rb-999').code, 'BATCH_NOT_FOUND');

  const undo = bulkUndo(root, res.batch.id, { by: 'Ann', now: () => start + 60_000 });
  assert.equal(undo.ok, true);
  assert.deepEqual(undo.value.failed, []);
  assert.equal(read('learnings.json').learnings[0].status, 'proposed');
  assert.equal(read('plan_changes.json').changes[0].status, 'proposed');
  assert.equal(bulkUndo(root, res.batch.id, { now: () => start + 61_000 }).code, 'UNDO_DONE');

  assert.equal(bulkApprove(root, ['nothing'], { now: () => start }).batch, null);
  console.log('review bulk ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
