import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readEvents } from '../src/core/activity/event-log.js';
import { runGate } from '../src/app/task-gate.js';

console.log('--- CLI gate attempt events ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'timing-cli-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
const task = { id: 't1', verificationCommand: 'node -e "process.exit(0)"' };
const gate = await runGate({ root, taskId: 't1' }, task, root);
assert.ok('vResult' in gate);
const phases = readEvents(root).events
  .filter((e) => e.kind === 'attempt' && e.lane.id.startsWith('cli:'))
  .map((e) => e.data.phase);
assert.deepEqual(phases, ['start', 'finish']);
console.log('  ok the gate writes attempt start and finish');
fs.rmSync(root, { recursive: true, force: true });
