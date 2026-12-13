import assert from 'node:assert/strict';
import { renderScorecard, renderTaskScore } from '../src/commands/scorecard-render.ts';

console.log('--- Scorecard time render ---');
const group = (time) => ({
  key: { role: 'worker' }, tasks: 1, fewTasks: false, time,
  firstTry: { passed: 1, of: 1, percent: null }, gate: 0, flake: 0, noCheck: 0,
  violations: { tasksWithAny: 0, byRule: {} }, tokens: { fresh: 0, cacheRead: 0 },
  costUsd: null, findings: { high: 0, medium: 0, low: 0 }, fixes: 0,
  decisions: { made: 0, undone: 0 },
});
const card = (time) => ({
  by: 'role', groups: [group(time)], notRecorded: { count: 0, taskIds: [] },
  unattributedViolations: 0, limits: { hitsByDay: [] }, notMeasured: [],
});
let out = renderScorecard(card({ medianWallMs: 125000, medianActiveMs: 60000 }));
assert.match(out, /median wall 2m 5s, active 1m 0s/);
out = renderScorecard(card({ medianWallMs: null, medianActiveMs: null }));
assert.match(out, /time not measured/);

const task = (time) => ({
  taskId: 't1', milestoneId: 'm1', doer: { role: 'worker' }, attempts: [],
  violations: {}, findings: {}, tokens: { fresh: 0 }, fixedBy: [], time,
});
out = renderTaskScore(task({ wallMs: 100000, activeMs: 60000, verifyMs: 10000,
  waitPmMs: 20000, waitHumanMs: 10000, byRole: { worker: 100000 } }));
assert.match(out, /time: wall 1m 40s, active 1m 0s, verify 10s, waiting PM 20s, human 10s/);
out = renderTaskScore(task(null));
assert.match(out, /time: not measured/);
console.log('ok');
