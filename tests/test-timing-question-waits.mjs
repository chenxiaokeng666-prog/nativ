import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { emitWaitEvent } from '../src/app/task-shared.ts';
import { readEvents } from '../dist/core/activity/event-log.js';

console.log('--- Timing question waits ---');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qwait-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });

emitWaitEvent(root, 't1', 'question', 'open', 'q1');
emitWaitEvent(root, 't1', 'question', 'close', 'q1');
const waits = readEvents(root).events.filter((e) => e.kind === 'wait');
assert.deepEqual(waits.map((e) => e.data.phase), ['open', 'close']);
assert.equal(waits[0].data.what, 'question');
assert.equal(waits[0].data.ref, 'q1');
assert.equal(waits[0].task.id, 't1');
console.log('  ok wait open and close events are written');

assert.doesNotThrow(() => emitWaitEvent('/nonexistent/\0bad', 't1', 'question', 'open', 'q'));
console.log('  ok emitWaitEvent never throws');
fs.rmSync(root, { recursive: true, force: true });
