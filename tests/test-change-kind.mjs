// changeKind: task add --change, plan edit --change with undo, and old plans unchanged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addTask } from '../src/app/index.js';
import { editPlanDirect, isRefusal } from '../src/core/plan-changes.js';
import { listDigest } from '../src/core/review-digest.js';
import { undoDigestEntry } from '../src/core/review/undo.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-kind-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true',
});
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task('t1')] }],
}));
const tasks = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks;
const noCheck = () => null;
delete process.env.NATIV_RUN_ID;
delete process.env.NATIV_AGENT_ID;
const quiet = async (fn) => {
  const log = console.log;
  console.log = () => {};
  try { return await fn(); } finally { console.log = log; }
};

assert.equal('changeKind' in tasks()[0], false);

const bad = await quiet(() => addTask(
  { title: 'X', root, options: { verify: 'true', change: 'huge' } }, { planCheck: noCheck }));
assert.equal(bad.ok, false);
assert.match(bad.message ?? bad.error?.message ?? JSON.stringify(bad), /breaking, feature, fix, internal/);

const added = await quiet(() => addTask(
  { title: 'New', root, options: { verify: 'true', change: 'fix' } }, { planCheck: noCheck }));
assert.equal(added.ok, true);
assert.equal(added.result.task.changeKind, 'fix');

const edit = editPlanDirect(root, { taskId: 't1', changeKind: 'feature', reason: 'why' });
assert.equal(isRefusal(edit), false);
assert.equal(tasks()[0].changeKind, 'feature');
assert.equal(edit.change.changeKind, 'feature');
const entry = listDigest(root, {}).value.entries[0];
assert.equal(undoDigestEntry(root, entry.id, 'Ann').ok, true);
assert.equal('changeKind' in tasks()[0], false);

const refused = editPlanDirect(root, { taskId: 't1', changeKind: 'nope', reason: 'r' });
assert.match(refused.message, /breaking, feature, fix, internal/);
console.log('change kind ok');
