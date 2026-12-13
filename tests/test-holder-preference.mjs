import assert from 'node:assert/strict';
import { doerLane } from '../dist/core/scorecard/attribution.js';

console.log('--- Holder preference ---');
let n = 0;
const ev = (lane, kind, data, task) => ({
  v: 1, at: new Date(Date.UTC(2026, 0, 1, 0, 0, n++)).toISOString(),
  src: 'hook', lane: { session: 's1', ...lane }, kind, data, ...(task ? { task } : {}),
});
const main = { id: 's:s1', role: 'main' };
const worker = { id: 's:s1/a:w', agent: 'w', role: 'worker' };
const task = { id: 'task-1', targetFiles: ['src/none.ts'] };
const hold = { id: 'task-1', via: 'command' };
const before = '2027-01-01T00:00:00.000Z';

let events = [
  ev(main, 'tool', { name: 'Bash', ok: true }, hold),
  ev(worker, 'tool', { name: 'Bash', ok: true }, hold),
];
assert.equal(doerLane(events, task, before), worker.id);
console.log('  ok agent lane beats main command holder');

events = [ev(worker, 'tool', { name: 'Bash', ok: true }, hold), ev(main, 'tool', { name: 'Bash', ok: true }, hold)];
assert.equal(doerLane(events, task, before), worker.id);
console.log('  ok later main command does not override');

events = [ev(main, 'tool', { name: 'Bash', ok: true }, hold)];
assert.equal(doerLane(events, task, before), main.id);
console.log('  ok main credited when no agent held');

events = [
  ev(main, 'tool', { name: 'Bash', ok: true }, { id: 'task-1', via: 'worktree' }),
  ev(worker, 'tool', { name: 'Bash', ok: true }, hold),
  ev(main, 'tool', { name: 'Bash', ok: true }, { id: 'task-1', via: 'worktree' }),
];
assert.equal(doerLane(events, task, before), worker.id);
console.log('  ok main worktree command does not take the task from an agent');
