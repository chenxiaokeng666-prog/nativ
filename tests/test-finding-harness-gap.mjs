import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runFindingAdd, FINDING_KINDS } from '../dist/commands/finding.js';
import { readEvents } from '../dist/core/activity/event-log.js';

console.log('--- Finding harness-gap ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-gap-'));
fs.mkdirSync(path.join(root, '.ai'));
const plan = { milestones: [{ id: 'm1', tasks: [{ id: 'task-1' }] }] };
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));

assert.ok(FINDING_KINDS.includes('harness-gap'));
process.exitCode = 0;
const log = console.log;
console.log = () => {};
try { runFindingAdd('task-1', root, { kind: 'harness-gap', severity: 'low' }); } finally { console.log = log; }
assert.equal(process.exitCode, 0);
const events = readEvents(root).events;
assert.equal(events.length, 1);
assert.equal(events[0].data.kind, 'harness-gap');
console.log('  ok harness-gap finding is stored');
