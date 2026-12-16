import './helpers/test-home.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

// Run with `node tests/test-owner-pause-step.mjs` after `npm run build`.
import { QueueRunner, rootStopFlag } from '../dist/runner/queue-runner.js';
import {
  PAUSE_STEP_MESSAGE, denyMessage, readFreshStopFlag, stopDenies,
} from '../dist/core/stop-flag.js';

console.log('--- Owner pause after step ---');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pause-step-'));
const task = { id: 't1', title: 't1', status: 'pending', dependencies: [],
  targetFiles: ['src/t1.ts'], assignedSubagent: 'backend' };
const m = { id: 'm1', name: 'One', tasks: [task] };
let state = { v: 1, state: 'starting', host: 'cli', pid: 1, startedAt: '', heartbeatAt: '',
  concurrency: 1, stopRequested: false, stopNow: false };
const runs = new Map();
const log = [];
const deps = {
  supervisor: {
    async dispatch(o) { log.push('dispatch'); runs.set(o.taskId, { taskId: o.taskId, status: 'running' }); return {}; },
    async resume(id) { log.push('resume'); runs.set(id, { taskId: id, status: 'running' }); return {}; },
    stopAfterStep(id) { log.push('stop'); runs.set(id, { taskId: id, status: 'paused' }); },
    listPaused: () => [], getRun: (id) => runs.get(id) ?? null, async abort() {},
  },
  milestone: () => m,
  store: { read: () => state, write: (p) => (state = { ...state, ...p }), release() {} },
  now: () => 0, newRunId: () => 'r1', model: () => 'sonnet',
  claim: async (id) => { task.status = 'in_progress'; },
  reclaim: async () => {}, block: async () => { log.push('block'); }, refreshClaim: async () => {},
  merge: () => ({ merged: true }), branchGone: () => false,
  ensureBranch: (s, id) => ({ branch: `nativ/${id}`, worktreeDir: `/wt/${id}` }),
  check: async (mm, r, n) => ({ status: 'pass', summary: 'ok', fixRounds: n }),
  documenter: async () => ({ status: 'skipped', reason: 'none' }),
  archive: async () => ({ status: 'archived', pause: false }),
  probe: async () => true, notify: () => {}, event: () => {},
  stopFlag: rootStopFlag(root),
};
const runner = new QueueRunner(deps);
await runner.tick();
state = { ...state, pauseRequested: true, afterStep: true };
await runner.tick();
assert.deepEqual(log, ['dispatch', 'stop']);
assert.equal(state.state, 'paused_owner');
await runner.tick();
assert.ok(!log.includes('block'), 'a stopped run is not a failed attempt');
assert.equal(state.resumed, undefined);

// A chat session is denied with the approved text
const flag = readFreshStopFlag(root);
assert.ok(flag?.afterStep);
const denied = stopDenies(root, 'Write', ['t1'], {});
assert.equal(denyMessage(denied, 't1'), PAUSE_STEP_MESSAGE);

state = { ...state, pauseRequested: false };
await runner.tick();
assert.deepEqual(log, ['dispatch', 'stop', 'resume']);
assert.equal(state.state, 'running');
assert.equal(readFreshStopFlag(root), null, 'flag cleared on resume');
fs.rmSync(root, { recursive: true, force: true });
console.log('Owner pause after step passed.');
