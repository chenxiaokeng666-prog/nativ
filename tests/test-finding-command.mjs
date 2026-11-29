import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runFindingAdd, runFindingList } from '../dist/commands/finding.js';
import { readEvents } from '../dist/core/activity/event-log.js';

console.log('--- Finding command ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-finding-'));
fs.mkdirSync(path.join(root, '.ai'));
const plan = {
  milestones: [
    { id: 'm1', tasks: [{ id: 'task-1' }], archived: { taskIds: ['task-0'], file: 'x.json' } },
  ],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));

function capture(fn) {
  const out = [];
  const err = [];
  const log = console.log;
  const error = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  process.exitCode = 0;
  try { fn(); } finally { console.log = log; console.error = error; }
  const failed = process.exitCode === 1;
  process.exitCode = 0;
  return { out, err, failed };
}

const add = (task, opts) => capture(() => runFindingAdd(task, root, opts));

assert.equal(add('task-9', { kind: 'defect', severity: 'low' }).failed, true);
assert.equal(add('task-1', { kind: 'nope', severity: 'low' }).failed, true);
assert.equal(add('task-1', { kind: 'defect', severity: 'huge' }).failed, true);
assert.equal(readEvents(root).events.length, 0);
console.log('  ok unknown task, kind and severity are refused');

const ok = add('task-1', { kind: 'defect', severity: 'high', file: 'src/a.ts' });
assert.equal(ok.failed, false);
assert.match(ok.out[0], /^f-[0-9a-f]{6}$/);
const archived = add('task-0', { kind: 'style', severity: 'low' });
assert.equal(archived.failed, false);
console.log('  ok a live and an archived task are accepted and print the id');

const events = readEvents(root).events;
assert.equal(events.length, 2);
assert.equal(events[0].kind, 'finding');
assert.deepEqual(events[0].task, { id: 'task-1', via: 'command' });
assert.equal(events[0].data.id, ok.out[0]);
assert.equal(events[0].data.path, 'src/a.ts');
assert.equal('text' in events[0].data, false);
console.log('  ok the event carries the ids and no text field');

const all = capture(() => runFindingList(root, { json: true }));
assert.equal(JSON.parse(all.out.join('\n')).length, 2);
const one = capture(() => runFindingList(root, { task: 'task-0', json: true }));
assert.equal(JSON.parse(one.out.join('\n')).length, 1);
console.log('  ok list filters by task');

fs.rmSync(root, { recursive: true, force: true });
