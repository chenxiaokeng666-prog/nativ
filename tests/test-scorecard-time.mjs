import assert from 'node:assert/strict';
import { foldScorecard } from '../src/core/scorecard/fold.ts';

console.log('--- Scorecard time ---');
const W = { id: 'a:w1', agent: 'w1', role: 'worker', model: 'claude-sonnet-5-5', session: 's1' };
const at = (s) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
const ev = (s, kind, data, lane = W) =>
  ({ v: 1, at: at(s), src: 'hook', lane, kind, data, task: { id: 't1', via: 'worktree' } });
const task = { id: 't1', milestoneId: 'm1', targetFiles: ['src/t1.ts'] };

const events = [
  ev(0, 'agent', { phase: 'start' }),
  ev(10, 'wait', { what: 'question', phase: 'open', ref: 'q1' }),
  ev(30, 'wait', { what: 'question', phase: 'close', ref: 'q1' }),
  ev(40, 'wait', { what: 'decision', phase: 'open', ref: 'd1' }),
  ev(50, 'wait', { what: 'decision', phase: 'close', ref: 'd1' }),
  ev(60, 'attempt', { phase: 'start' }),
  ev(70, 'attempt', { phase: 'finish' }),
  ev(100, 'agent', { phase: 'stop' }),
];
let r = foldScorecard(events, [task], 'role');
const time = r.tasks[0].time;
assert.equal(time.wallMs, 100000);
assert.equal(time.waitPmMs, 20000);
assert.equal(time.waitHumanMs, 10000);
assert.equal(time.verifyMs, 10000);
assert.equal(time.activeMs, 60000);
assert.deepEqual(time.byRole, { worker: 100000 });
assert.equal(r.scorecard.groups[0].time.medianWallMs, 100000);

r = foldScorecard([ev(0, 'tool', { name: 'Edit', path: 'src/t1.ts', ok: true })], [task], 'role');
assert.equal(r.tasks[0].time, null);
console.log('ok');
