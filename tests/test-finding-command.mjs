import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runFindingAdd, runFindingList } from '../dist/commands/finding.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';
import { readEvents } from '../dist/core/activity/event-log.js';

console.log('--- Finding command ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-finding-'));
fs.mkdirSync(path.join(root, '.ai'));
const plan = {
  milestones: [
    { id: 'm0', tasks: [], archived: { taskIds: ['task-0'], file: 'm0.json' } },
    { id: 'm1', tasks: [{ id: 'task-1' }] },
  ],
};
const archiveFile = path.join(statePath(resolveState(root), 'archiveDir'), 'm0.json');
fs.mkdirSync(path.dirname(archiveFile), { recursive: true });
fs.writeFileSync(archiveFile, JSON.stringify({ tasks: [] }));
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

// Fix tasks: one live, one archived, one not completed.
const fresh = add('task-1', { kind: 'defect', severity: 'low' }).out[0];
const unfixed = add('task-1', { kind: 'defect', severity: 'low' }).out[0];
const live = [
  { id: 'task-1', status: 'completed', description: `Fix for Finding ${ok.out[0]}.` },
  { id: 'task-2', status: 'pending', description: `verifier finding ${unfixed}` },
];
const archivedTasks = [{ id: 'task-0', status: 'completed', notes: `finding ${archived.out[0]}` }];
fs.writeFileSync(archiveFile, JSON.stringify({ tasks: archivedTasks }));
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  milestones: [
    { id: 'm0', tasks: [], archived: { taskIds: ['task-0'], file: 'm0.json' } },
    { id: 'm1', tasks: live },
  ],
}));

const marked = capture(() => runFindingList(root, { json: true }));
const byId = Object.fromEntries(JSON.parse(marked.out.join('\n')).map((e) => [e.data.id, e]));
assert.equal(byId[ok.out[0]].fixedBy, 'task-1');
assert.equal(byId[archived.out[0]].fixedBy, 'task-0');
assert.equal(byId[unfixed].fixedBy, undefined);
assert.equal(byId[fresh].fixedBy, undefined);
const text = capture(() => runFindingList(root));
assert.equal(text.out.filter((l) => l.includes('fixed-by:')).length, 2);
assert.match(text.out.at(-1), /^2 open finding.*nativ finding answer/);
console.log('  ok open findings with a completed fix task are marked, live and archived');

fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  milestones: [{ id: 'm1', tasks: [{ id: 'task-1', status: 'pending', description: 'x' }] }],
}));
const none = capture(() => runFindingList(root));
assert.equal(none.out.some((l) => /fixed-by|nativ finding answer/.test(l)), false);
console.log('  ok no count line without a fixed finding');

// A missing, malformed or list-less archive warns and spares other milestones.
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  milestones: [
    { id: 'm0', tasks: [], archived: { taskIds: ['task-0'], file: 'm0.json' } },
    { id: 'm1', tasks: live },
  ],
}));
for (const [label, content] of [['missing', null], ['not json', '{oops'], ['no tasks', '{}']]) {
  if (content === null) fs.rmSync(archiveFile, { force: true });
  else fs.writeFileSync(archiveFile, content);
  const bad = capture(() => runFindingList(root, { json: true }));
  assert.equal(bad.failed, false, label);
  const rows = JSON.parse(bad.out.join('\n'));
  assert.equal(rows.length, 4, label);
  assert.equal(rows.find((e) => e.data.id === ok.out[0]).fixedBy, 'task-1', label);
  assert.equal(bad.err.length, 1, label);
  assert.match(bad.err[0], /m0\.json.*milestone m0.*not checked/, label);
}
console.log('  ok a bad archive warns and keeps the list and other marks');

fs.rmSync(root, { recursive: true, force: true });
