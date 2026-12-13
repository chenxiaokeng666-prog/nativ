import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadTelemetry,
  recordTaskStart,
  recordTaskComplete,
  recordRunnerUsage,
  recordVerificationFailure,
  emptyActualUsage,
} from '../dist/core/telemetry.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-telemetry-attempts-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const task = { id: 'task-1', title: 'T', assignedSubagent: 'backend', targetFiles: [] };
const file = path.join(dir, '.ai', 'telemetry.json');

await recordTaskStart(dir, task);
for (let i = 0; i < 3; i++) await recordVerificationFailure(dir);
await recordTaskComplete(dir, task, {
  command: 'x', durationMs: 1, exitCode: 0, success: true,
});
assert.equal(loadTelemetry(file, 'p').summary.verificationPassRate, 0.25);

const usage = (model, n) => ({ ...emptyActualUsage(model), turns: 1, inputTokens: n });
await recordRunnerUsage(dir, task, usage('claude-sonnet-5-5', 10));
await recordRunnerUsage(dir, task, usage('claude-haiku-5-5', 5));
const rec = loadTelemetry(file, 'p').tasks.find((t) => t.taskId === 'task-1');
assert.deepEqual(Object.keys(rec.actualUsageByModel).sort(), ['claude-haiku-5-5', 'claude-sonnet-5-5']);
assert.equal(rec.actualUsage.inputTokens, 15);
console.log('telemetry attempts tests passed');
