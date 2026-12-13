import assert from 'node:assert/strict';
import { foldScorecard } from '../dist/core/scorecard/fold.js';
import { mergeRollup } from '../dist/core/scorecard/rollup.js';

console.log('--- Scorecard keeps recorded doer of archived tasks ---');

const tasks = [{ id: 't1', milestoneId: 'm1', targetFiles: [], completed: true }];
const ev = {
  v: 1, at: '2020-01-01T01:00:00.000Z', kind: 'verify', src: 'cli', lane: { id: 'cli' },
  task: { id: 't1' }, data: { pass: true, durationMs: 5 },
};
const doer = { role: 'worker', model: 'claude-sonnet-5-5', lane: 'w1' };

const plain = foldScorecard([ev], tasks, 'both', {}).scorecard;
assert.deepEqual(plain.groups, []);
assert.deepEqual(plain.notRecorded.taskIds, ['t1']);

const kept = foldScorecard([ev], tasks, 'both', { t1: doer }).scorecard;
assert.equal(kept.groups.length, 1);
assert.deepEqual(kept.groups[0].key, { role: 'worker', model: 'claude-sonnet-5-5' });
assert.equal(kept.notRecorded.count, 0);

const old = { v: 1, coveredThrough: null, tasks: {
  t1: { ...foldScorecard([ev], tasks, 'both', { t1: doer }).tasks[0], upTo: '2019-01-01' } } };
const next = mergeRollup(old, [ev], tasks, null);
assert.equal(next.tasks.t1.doer.role, 'worker');
console.log('ok');
