// Decision waits: a card open writes a wait open event; a decision writes the close event.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCardOpen } from '../dist/commands/card.js';
import { decideProposal } from '../dist/app/decide.js';
import { mintGrant } from '../dist/core/grants.js';
import { proposeLearning } from '../dist/core/learnings.js';
import { writeAgreement } from '../dist/core/plan-agreement.js';
import { readEvents } from '../dist/core/activity/event-log.js';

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

mint('card open', '--item 6 --reason ship');
const notify = async () => ({ sent: true, errors: [] });
const card = await quiet(() => runCardOpen(
  { item: 6, reason: 'ship', dir: root }, { keyProvider: key, args: '--item 6 --reason ship', notify },
));
assert.ok(card, 'card opened');
assert.deepEqual(waits().map((e) => [e.data.what, e.data.phase]), [['decision', 'open']]);
console.log('  ok card open writes a wait open event');

const lesson = proposeLearning(root, { insight: 'one' });
mint('decide', `lesson ${lesson.id} approve`);
const res = decideProposal({
  kind: 'lesson', id: lesson.id, decision: 'approve', dir: root, grantKey: key,
  args: `lesson ${lesson.id} approve`,
  goal: 'G1', serves: 't1', source: 'plan:plan.md', risk: 'low', reason: 'ok',
});
assert.equal(res.failed, false);
const closes = waits().filter((e) => e.data.phase === 'close');
assert.equal(closes.length, 1);
assert.equal(closes[0].data.what, 'decision');
assert.equal(closes[0].data.ref, lesson.id);
console.log('  ok a decision writes a wait close event');
fs.rmSync(root, { recursive: true, force: true });
