import assert from 'node:assert/strict';
import { foldScorecard } from '../dist/core/scorecard/fold.js';

console.log('--- Scorecard not recorded ---');

const tasks = [
  { id: 't1', milestoneId: 'm1', targetFiles: [], completed: true },
  { id: 't2', milestoneId: 'm1', targetFiles: [] },
];
for (const by of ['role', 'model', 'both']) {
  const r = foldScorecard([], tasks, by);
  assert.deepEqual(r.scorecard.notRecorded, { count: 1, taskIds: ['t1'] });
  assert.equal(r.scorecard.groups.length, 0);
}
console.log('ok');
