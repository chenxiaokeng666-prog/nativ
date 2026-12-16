import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readEvents } from '../dist/core/activity/event-log.js';
import { staticGuard } from '../dist/core/hooks/static-guard.js';
import { runFindingAdd, runFindingAnswer, runFindingList, runVerdict } from '../dist/commands/finding.js';

console.log('--- Finding answer ---');

for (const k of ['NATIV_ROLE', 'NATIV_RUN_ID', 'NATIV_TASK_ID']) delete process.env[k];
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-finding-answer-'));
fs.mkdirSync(path.join(root, '.ai'));
const plan = { milestones: [{ id: 'm1', tasks: [{ id: 'task-1' }] }] };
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

const id = capture(() => runFindingAdd('task-1', root, { kind: 'defect', severity: 'high' })).out[0];
const answer = (fid, opts) => capture(() => runFindingAnswer(fid, root, opts));

const unknown = answer('f-nope', { as: 'accepted', reasonKind: 'settled' });
assert.equal(unknown.failed, true);
const badOutcome = answer(id, { as: 'maybe', reasonKind: 'settled' });
assert.equal(badOutcome.failed, true);
assert.match(badOutcome.err[0], /accepted, declined/);
const badReason = answer(id, { as: 'accepted', reasonKind: 'because' });
assert.equal(badReason.failed, true);
assert.match(badReason.err[0], /settled, mistaken, fixture-change, other/);
console.log('  ok unknown id, outcome and reason kind are refused');

process.env.NATIV_ROLE = 'verifier';
assert.equal(answer(id, { as: 'declined', reasonKind: 'mistaken' }).failed, true);
delete process.env.NATIV_ROLE;
console.log('  ok a verifier cannot answer');

const list = () => JSON.parse(capture(() => runFindingList(root, { json: true })).out.join(''));
assert.equal(list()[0].state, 'open');
assert.equal(answer(id, { as: 'declined', reasonKind: 'mistaken' }).failed, false);
const [row] = list();
assert.equal(row.state, 'declined');
assert.equal(row.reasonKind, 'mistaken');
assert.equal(list().length, 1);
assert.match(capture(() => runFindingList(root, {})).out[0], /declined mistaken/);
console.log('  ok list shows state and reason kind');

assert.equal(capture(() => runVerdict('task-1', root, { result: 'fail' })).failed, true);
const second = capture(() => runFindingAdd('task-1', root, { kind: 'style', severity: 'low' })).out[0];
const verdict = capture(() => runVerdict('task-1', root, { result: 'fail' }));
assert.equal(verdict.failed, false);
assert.match(verdict.out[0], /0 high, 0 medium, 1 low/);
assert.ok(second);
console.log('  ok verdict counts only open findings');

const kinds = readEvents(root).events.map((e) => e.kind);
assert.equal(kinds.filter((k) => k === 'finding').length, 2);
assert.equal(kinds.filter((k) => k === 'finding-answer').length, 1);
console.log('  ok an answer is its own event kind');

const call = (agent_type) => ({
  tool_name: 'Bash', tool_input: { command: 'nativ finding answer f-1 --as accepted' },
  ...(agent_type ? { agent_type } : {}),
});
for (const agent of ['worker', 'verifier']) {
  assert.equal(staticGuard(call(agent))?.kind, 'deny', agent);
}
assert.notEqual(staticGuard(call())?.kind, 'deny');
console.log('  ok the hook denies finding answer for worker and verifier');
