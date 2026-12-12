import assert from 'node:assert/strict';
import { signalOf } from '../src/core/lessons/miner.ts';

const base = {
  v: 1, at: '2026-01-01T00:00:00Z', src: 'cli', lane: { id: 'l', role: 'backend' },
  task: { id: 't1', via: 'env' }, kind: 'task',
};
const tasks = new Map([['t1', ['src/core/a.ts']]]);
const typed = { ...base, data: { action: 'escalate', escalationType: 'schema_flaw' } };
const old = { ...base, data: { action: 'escalate' } };
assert.equal(signalOf(typed, tasks).kind, 'escalate:schema_flaw');
assert.equal(signalOf(old, tasks).kind, 'escalate');
console.log('lesson escalate type ok');
