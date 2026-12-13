import assert from 'node:assert/strict';
import { fitLine } from '../dist/core/activity/event-log.js';
import { eventText } from '../dist/core/activity/lane-text.js';

console.log('--- Scorecard event types ---');

const base = { v: 1, at: '2026-01-01T00:00:00.000Z', src: 'cli', lane: { id: 'l' } };
const finding = {
  ...base, kind: 'finding', task: { id: 'task-1', via: 'command' },
  data: { id: 'f-abc123', kind: 'defect', severity: 'high', path: 'a.ts' },
};
assert.equal(eventText(finding), 'finding high defect');

const long = { ...finding, data: { ...finding.data, path: 'x'.repeat(3000) } };
const line = JSON.parse(fitLine(long));
assert.deepEqual(line.data, { id: 'f-abc123', kind: 'defect', severity: 'high' });

const verify = {
  ...base, kind: 'verify',
  data: { pass: false, durationMs: 5, cause: 'timeout', filesHash: 'ab', lines: 3 },
};
assert.equal(JSON.parse(fitLine(verify)).data.filesHash, 'ab');
const old = { ...base, kind: 'verify', data: { pass: true, durationMs: 1 } };
assert.equal(eventText(old), 'verify passed');

console.log('PASS');
