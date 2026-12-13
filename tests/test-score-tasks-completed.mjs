import assert from 'node:assert/strict';
import { scoreTasksOf } from '../dist/core/milestone-archive.js';
import { foldScorecard } from '../dist/core/scorecard/fold.js';

console.log('--- scoreTasksOf completed ---');
const plan = { milestones: [
  { id: 'm1', tasks: [], archived: { taskIds: ['a1', 'a2'], droppedTaskIds: ['a2'] } },
  { id: 'm2', tasks: [
    { id: 'p1', status: 'completed', targetFiles: [] },
    { id: 'p2', status: 'pending', targetFiles: [] },
  ] },
] };
const tasks = scoreTasksOf(plan);
const done = tasks.filter((t) => t.completed).map((t) => t.id);
assert.deepEqual(done, ['a1', 'p1']);
assert.equal(tasks.some((t) => t.id === 'a2'), false);
const r = foldScorecard([], tasks, 'role');
assert.deepEqual(r.scorecard.notRecorded, { count: 2, taskIds: ['a1', 'p1'] });
console.log('ok');
