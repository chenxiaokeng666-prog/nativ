import assert from 'node:assert/strict';
import { scorecardTrend } from '../src/core/scorecard/trends.ts';

console.log('--- Scorecard trends ---');

const mk = (i, firstTry, role = 'backend', model = 'm1') => ({
  taskId: `t${i}`,
  doer: { role, model, lane: null },
  attempts: [{ at: `2026-01-${String(i).padStart(2, '0')}T00:00:00Z`, pass: firstTry, class: 'gate' }],
  firstTry,
});
const key = { role: 'backend', model: 'm1' };
const tasks = [
  mk(1, false), mk(2, false), mk(3, true), mk(4, true),
  mk(5, true, 'frontend'), mk(6, true, 'backend', 'm2'),
];

const t = scorecardTrend(tasks, key, 2, 2);
assert.equal(t.recent.tasks, 2);
assert.equal(t.previous.tasks, 2);
assert.equal(t.recent.firstTryPercent, 100);
assert.equal(t.previous.firstTryPercent, 0);
assert.equal(t.delta, 100);
assert.equal(t.fewTasks, false);

const few = scorecardTrend(tasks, key, 3, 5);
assert.equal(few.fewTasks, true);
assert.equal(few.previous.tasks, 1);

const none = scorecardTrend([], key, 2, 2);
assert.equal(none.delta, null);
assert.equal(none.fewTasks, true);
console.log('ok');
