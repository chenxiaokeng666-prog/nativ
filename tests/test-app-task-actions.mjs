import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { reclaimTasks, escalateTask, renderReclaim, renderEscalate, renderBlock } from '../src/app/index.ts';

console.log('--- reclaim, escalate and text renderers ---');
delete process.env.NATIV_AGENT_ID;

const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: '', notes: '', ...extra,
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-app-actions-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const plan = {
  version: '1.0.0', projectName: 'app', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [
    task('t1', { status: 'in_progress', claimedAt: '2000-01-01T00:00:00.000Z', claimedBy: 'a' }),
    task('t2'),
    task('t3', { notes: 'Done when: (1) x' }),
  ] }],
};
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));

const allow = { forceAllowed: () => true };
const bad = await reclaimTasks({ root: dir, olderThan: -1 }, allow);
assert.equal(bad.ok, false);
assert.equal(bad.code, 'bad_hours');
const denied = await reclaimTasks({ root: dir, force: true }, { forceAllowed: () => false });
assert.equal(denied.code, 'headless');
assert.equal(renderReclaim(denied, true).lines.length, 0);

const dry = await reclaimTasks({ root: dir, dryRun: true }, allow);
assert.equal(dry.ok && dry.reclaimed.length, 1);
const done = await reclaimTasks({ root: dir }, allow);
assert.equal(done.reclaimed[0].id, 't1');
assert.equal(renderReclaim(done, true).failed, false);

const esc = await escalateTask(
  { taskId: 't2', root: dir, type: 'schema_flaw', details: 'gap', affected: 'a, b' },
  { contractsBase: dir },
);
assert.equal(esc.ok, true);
assert.deepEqual(esc.affected, ['a', 'b']);
assert.match(renderEscalate(esc).lines[0].text, /Escalated to the Architect/);
const saved = JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'));
assert.equal(saved.milestones[0].tasks[1].status, 'blocked');
assert.equal(saved.milestones[0].tasks[1].notes, `Escalated [${esc.escalationId}]: gap`);

const keep = await escalateTask({ taskId: 't3', root: dir, details: 'gap' }, { contractsBase: dir });
const kept = JSON.parse(fs.readFileSync(path.join(dir, '.ai', 'master_plan.json'), 'utf8'));
assert.equal(
  kept.milestones[0].tasks[2].notes,
  `Escalated [${keep.escalationId}]: gap\nDone when: (1) x`,
);

const missing = await escalateTask({ taskId: 'nope', root: dir }, { contractsBase: dir });
assert.equal(missing.code, 'not_found');
const badType = await escalateTask({ taskId: 't2', root: dir, type: 'x' }, { contractsBase: dir });
assert.equal(badType.code, 'bad_type');

const shown = renderBlock({ ok: false, code: 'refused', reason: 'no' });
assert.equal(shown.failed, true);
assert.equal(shown.lines[0].err, true);
console.log('ok');
