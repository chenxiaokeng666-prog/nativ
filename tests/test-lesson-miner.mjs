import assert from 'node:assert/strict';
import { mineEvents, signalOf } from '../src/core/lessons/miner.ts';

const t0 = Date.parse('2026-01-01T00:00:00Z');
const lane = { id: 'l', role: 'backend' };
const task = { id: 't1', via: 'env' };
const at = (n) => new Date(t0 + n * 1000).toISOString();
const tasks = [{ id: 't1', targetFiles: ['src/core/a.ts'] }];
const fail = (n) => ({
  v: 1, at: at(n), src: 'cli', lane, task, kind: 'verify',
  data: { pass: false, durationMs: 1, codes: ['TS1'] },
});
const events = [
  fail(1), fail(2),
  { v: 1, at: at(3), src: 'cli', lane, task, kind: 'verify', data: { pass: true, durationMs: 1 } },
  { v: 1, at: at(4), src: 'cli', lane, task, kind: 'task', data: { action: 'escalate' } },
  { v: 1, at: at(5), src: 'cli', lane, kind: 'verify', data: { pass: false, durationMs: 1 } },
];
let store = mineEvents({ candidates: [], rejected: {} }, events, tasks, t0);
assert.equal(store.candidates.length, 2);
const verify = store.candidates.find((c) => c.kind === 'verify');
assert.equal(verify.evidence.length, 2);
assert.equal(verify.area, 'src/core');
assert.equal(verify.role, 'backend');

// Mining the same events again adds nothing.
store = mineEvents(store, events, tasks, t0);
assert.equal(store.candidates.find((c) => c.kind === 'verify').evidence.length, 2);
assert.equal(signalOf(events[2], new Map()), null);
console.log('test-lesson-miner ok');
