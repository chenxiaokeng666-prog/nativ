// Decision waits: a linked card open and its decision write paired open and close events.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCardOpen } from '../dist/commands/card.js';
import { decideProposal } from '../dist/app/decide.js';
import { mintGrant } from '../dist/core/grants.js';
import { proposeLearning } from '../dist/core/learnings.js';
import { writeAgreement } from '../dist/core/plan-agreement.js';
import { eventsDir, readEvents } from '../dist/core/activity/event-log.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-wait-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const task = {
  id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['src/a.ts'], status: 'pending', verificationCommand: 'true', notes: '',
};
const plan = {
  version: '1.0.0', projectName: 'demo', lastUpdated: '2026-01-01T00:00:00.000Z',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task] }],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
fs.writeFileSync(path.join(root, 'plan.md'), 'plan');
writeAgreement(root, {
  planHash: 'h', milestoneIds: ['m1'], taskIds: { m1: ['t1'] },
  goals: [{ id: 'G1', text: 'src work', areas: ['src/**'] }], at: 'now', by: 'human',
});
const key = () => 'k';
const dir = path.join(root, '.nativ', 'grants');
const mint = (verb, args) => mintGrant({ dir, verb, args, keyProvider: key, caller: 'pm', sessionId: 's' });
const waits = () => readEvents(root).events.filter((e) => e.kind === 'wait');
const quiet = async (fn) => {
  const { log, error } = console;
  console.log = console.error = () => {};
  try { return await fn(); } finally { Object.assign(console, { log, error }); }
};

const notify = async () => ({ sent: true, errors: [] });
const open = (extra, args) => {
  mint('card open', args);
  return quiet(() => runCardOpen(
    { item: 6, reason: 'ship', dir: root, ...extra }, { keyProvider: key, args, notify },
  ));
};
const decide = (id) => {
  mint('decide', `lesson ${id} approve`);
  return decideProposal({
    kind: 'lesson', id, decision: 'approve', dir: root, grantKey: key, args: `lesson ${id} approve`,
    goal: 'G1', serves: 't1', source: 'plan:plan.md', risk: 'low', reason: 'ok',
  });
};

const plain = await open({}, '--item 6 --reason ship');
assert.ok(plain, 'card opened');
assert.equal(waits().length, 0);
console.log('  ok an unlinked card writes no wait');

const lesson = proposeLearning(root, { insight: 'one' });
const args = `--item 6 --reason ship --proposal ${lesson.id} --task t1`;
await open({ proposal: lesson.id, task: 't1' }, args);
assert.equal(decide(lesson.id).failed, false);
const pair = waits().map((e) => [e.data.phase, e.data.ref, e.task.id]);
assert.deepEqual(pair, [['open', lesson.id, 't1'], ['close', lesson.id, 't1']]);
console.log('  ok a filed then decided item pairs open and close');

const other = proposeLearning(root, { insight: 'two' });
assert.equal(decide(other.id).failed, false);
assert.equal(waits().length, 2);
console.log('  ok a decision with no open writes no close');
const third = proposeLearning(root, { insight: 'three' });
await open({ proposal: third.id, task: 't1' }, `--item 6 --reason ship --proposal ${third.id} --task t1`);
const closes = () => waits().filter((e) => e.data.phase === 'close').length;
const before = closes();
assert.equal(decide(third.id).failed, false);
assert.equal(closes(), before + 1);
decide(third.id);
assert.equal(closes(), before + 1);
console.log('  ok deciding twice writes one close');

const fourth = proposeLearning(root, { insight: 'four' });
await open({ proposal: fourth.id, task: 't1' }, `--item 6 --reason ship --proposal ${fourth.id} --task t1`);
const evDir = eventsDir(root);
const names = fs.readdirSync(evDir).sort();
fs.mkdirSync(path.join(evDir, names[names.length - 1] + 'x'));
fs.rmSync(path.join(evDir, names[names.length - 1]));
fs.renameSync(path.join(evDir, names[names.length - 1] + 'x'), path.join(evDir, names[names.length - 1]));
assert.equal(decide(fourth.id).failed, false);
console.log('  ok an event read failure keeps the decision result');
fs.rmSync(root, { recursive: true, force: true });
