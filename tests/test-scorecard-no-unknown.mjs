import assert from 'node:assert/strict';
import { foldScorecard } from '../dist/core/scorecard/fold.js';

console.log('--- Scorecard never names a group unknown ---');

const at = (m) => `2020-01-01T01:${String(m).padStart(2, '0')}:00.000Z`;
const verify = (m, lane, id, pass = true) => ({
  v: 1, at: at(m), kind: 'verify', src: 'cli', lane: { id: lane },
  task: { id, via: 'command' }, data: { pass, durationMs: 5 },
});
const agent = (m, lane, role, model, id) => ({
  v: 1, at: at(m), kind: 'agent', src: 'hook', lane: { id: lane, role, model },
  task: { id, via: 'env' }, data: { phase: 'start' },
});

const tasks = ['a', 'b', 'c', 'd', 'e'].map((id) => (
  { id, milestoneId: 'm1', targetFiles: [], completed: true }));
const events = [
  agent(1, 'w-nomodel', 'worker', null, 'a'), verify(2, 'cli', 'a'),
  agent(3, 'w-model', 'worker', 'claude-sonnet-5-5', 'b'), verify(4, 'cli', 'b'),
  verify(5, 'cli-only', 'c'),
  verify(6, 'main', 'd'),
  agent(7, 'helper', 'explorer', 'claude-haiku-4-5', 'e'), verify(8, 'cli', 'e'),
];
const recorded = { c: { role: null, model: null, lane: null } };

const { scorecard } = foldScorecard(events, tasks, 'both', recorded, undefined, { strict: true });
for (const g of scorecard.groups) {
  assert.notEqual(g.key.role, null, 'no group has a null role');
  assert.notEqual(g.key.role, 'unknown');
  assert.notEqual(g.key.model, 'unknown');
}
const worker = scorecard.groups.filter((g) => g.key.role === 'worker');
assert.ok(worker.some((g) => g.key.model === null), 'worker lane without model groups under worker');
console.log('ok');
