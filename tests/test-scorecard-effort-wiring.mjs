import assert from 'node:assert/strict';
import { laneInfos, doerOf } from '../src/core/scorecard/attribution.ts';
import { runLane } from '../src/runner/run-lifecycle.ts';

const rec = { runId: 'r1', model: 'm', thinking: { effort: 'high' } };
assert.equal(runLane(rec).effort, 'high');
assert.equal('effort' in runLane({ runId: 'r2', thinking: null }), false);

const ev = (effort) => ({
  v: 1, at: '2026-01-01T00:00:00Z', src: 'runner', kind: 'attempt', data: { phase: 'start' },
  lane: { id: 'run:r1', runId: 'r1', role: 'worker', ...(effort ? { effort } : {}) },
});
assert.equal(doerOf('run:r1', laneInfos([ev('high')])).effort, 'high');
assert.equal(doerOf('run:r1', laneInfos([ev('high'), ev('low')])).effort, 'mixed');
assert.equal(doerOf('run:r1', laneInfos([ev()])).effort, null);
console.log('ok');
