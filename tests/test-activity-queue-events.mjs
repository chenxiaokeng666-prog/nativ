import assert from 'node:assert/strict';
import { foldLanes, eventText } from '../dist/core/activity/lanes.js';
import { fitLine } from '../dist/core/activity/event-log.js';

console.log('--- Queue and limit events ---');

const at = '2026-01-02T10:00:00.000Z';
const base = { v: 1, at, src: 'queue', lane: { id: 'queue' } };
const queue = (data) => ({ ...base, kind: 'queue', data });

assert.equal(eventText(queue({ action: 'dispatch', taskId: 'task-201' })), 'queue dispatch task-201');
assert.equal(eventText(queue({ action: 'archive', milestoneId: 'm1' })), 'queue archive m1');
assert.equal(eventText(queue({ action: 'stop' })), 'queue stop');
console.log('  ok queue lane text');

const limit = { ...base, kind: 'limit', data: { from: 'run', parsed: false } };
assert.equal(eventText(limit), 'limit run');
console.log('  ok limit lane text');

const old = { v: 1, at, src: 'hook', lane: { id: 'cli:t' }, kind: 'verify',
  data: { pass: true, durationMs: 5 } };
assert.equal(eventText(old), 'verify passed');
const withCause = { ...old, src: 'cli', data: { pass: false, durationMs: 5, cause: 'timeout',
  filesHash: 'abc', lines: 3, failedPhase: 'test' } };
assert.equal(eventText(withCause), 'verify failed (test)');
console.log('  ok old and extended verify lines');

const big = queue({ action: 'check', taskId: 'x'.repeat(200000) });
const line = fitLine(big);
assert.ok(line === null || JSON.parse(line).data.action === 'check');
console.log('  ok required queue fields survive trimming');

const runEv = (min, data, kind = 'run', lane) => ({
  v: 1, at: new Date(Date.parse(at) + min * 60000).toISOString(), src: 'runner',
  lane: lane ?? { id: 'run:r1', runId: 'r1' }, kind, data,
});
const events = [
  runEv(0, { runId: 'r1', status: 'running', engine: 'claude' }),
  runEv(1, { from: 'run', runId: 'r1', resumeAt: '2026-01-02T15:00:00.000Z', parsed: true }, 'limit'),
  runEv(2, { runId: 'r1', status: 'paused', engine: 'claude', reason: 'usage_limit' }),
];
const plan = { version: '1', projectName: 'p', lastUpdated: at, overallStatus: 'in_progress',
  activeMilestoneId: null, milestones: [] };
const lanes = foldLanes(events, plan, Date.parse(at) + 30 * 60000, { windowMinutes: 60 });
const lane = lanes.find((l) => l.id === 'run:r1');
assert.equal(lane.status, 'paused');
assert.equal(lane.resumeAt, '2026-01-02T15:00:00.000Z');
console.log('  ok paused run lane carries its resume time');
