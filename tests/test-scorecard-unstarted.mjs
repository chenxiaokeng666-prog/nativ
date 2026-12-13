import assert from 'node:assert/strict';
import { foldScorecard } from '../dist/core/scorecard/fold.js';

console.log('--- Scorecard unstarted tasks ---');

const tasks = [{ id: 't1', milestoneId: 'm1', targetFiles: ['src/t1.ts'] }];
const r = foldScorecard([], tasks, 'role');
assert.equal(r.scorecard.groups.length, 0);
assert.equal(r.tasks.length, 1);
console.log('ok');
