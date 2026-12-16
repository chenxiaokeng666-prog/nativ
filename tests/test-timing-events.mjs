import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendEvent, readEvents } from '../dist/core/activity/event-log.js';
import { eventText } from '../dist/core/activity/lane-text.js';
import { runTaskVerificationStep } from '../dist/runner/run-lifecycle.js';

console.log('--- Timing events ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'timing-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
const base = { v: 1, at: '2026-01-02T03:04:05.000Z', src: 'runner', lane: { id: 'run:r1' } };
const attempt = (phase) => ({ ...base, kind: 'attempt', data: { phase } });
const wait = (data) => ({ ...base, kind: 'wait', data });

assert.equal(appendEvent(root, attempt('start')), true);
assert.equal(appendEvent(root, wait({ what: 'question', phase: 'open', ref: 'q1' })), true);
const kinds = readEvents(root).events.map((e) => e.kind);
assert.deepEqual(kinds, ['attempt', 'wait']);
console.log('  ok attempt and wait events are accepted');

assert.equal(eventText(attempt('start')), 'attempt start');
assert.equal(eventText(wait({ what: 'decision', phase: 'close', ref: 'd1' })), 'wait decision close');
console.log('  ok lane text renders both');

const run = {
  record: { runId: 'r1', taskId: 't1', status: 'running', worktreeDir: root },
};
const task = { id: 't1', verificationCommand: 'node -e "process.exit(0)"' };
await runTaskVerificationStep(root, run, task, () => {}, () => {});
const phases = readEvents(root).events
  .filter((e) => e.kind === 'attempt' && e.lane.id === 'run:r1')
  .map((e) => e.data.phase);
assert.deepEqual(phases, ['start', 'start', 'finish']);
console.log('  ok the runner writes attempt start and finish');
fs.rmSync(root, { recursive: true, force: true });
