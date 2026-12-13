import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

// Run with `node tests/test-owner-pause-step-wiring.mjs` after `npm run build`.
import { AgentSupervisor } from '../dist/runner/agent-supervisor.js';
import { handleQueuePause } from '../dist/server/routes/queue-routes.js';
import { runQueuePause } from '../dist/commands/queue.js';

console.log('--- Owner pause after step wiring ---');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pause-wiring-'));

// The Studio route rejects a non-boolean afterStep before anything else
for (const bad of ['yes', 1, null]) {
  assert.throws(
    () => handleQueuePause(root, { afterStep: bad }),
    (e) => e.status === 400 && e.code === 'VALIDATION_ERROR',
  );
}
// A valid value passes validation and then meets the idle queue
assert.throws(
  () => handleQueuePause(root, { afterStep: true }),
  (e) => e.code === 'QUEUE_NOT_RUNNING',
);

// The command accepts the option and reports a queue that is not running
const lines = [];
const original = console.log;
console.log = (s) => lines.push(String(s));
runQueuePause(root, { afterStep: true, json: true });
console.log = original;
assert.deepEqual(JSON.parse(lines[0]), { running: false });

// The supervisor asks the launcher to stop after its step
const supervisor = new AgentSupervisor({ cwd: root });
const stops = [];
supervisor.stopAfterStep('missing');
supervisor.active.set('t1', { launch: { stop: (o) => stops.push(o) } });
supervisor.stopAfterStep('t1');
assert.deepEqual(stops, [{ afterStep: true }]);
assert.ok(supervisor.stepStops.has('t1'));

console.log('Owner pause after step wiring passed.');
