// The optional task skills field: validation, plan edit --skills, and undo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { editPlanDirect, isRefusal } from '../dist/core/plan-changes.js';
import { listDigest } from '../dist/core/review-digest.js';
import { undoDigestEntry } from '../dist/core/review/undo.js';
import { validateMasterPlanTask } from '../dist/scanner/types.js';
import { addTask } from '../dist/app/index.js';
import { runPlanEdit } from '../dist/commands/plan.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-skills-'));
fs.mkdirSync(path.join(root, '.ai'));
const planFile = path.join(root, '.ai', 'master_plan.json');
const task = (id, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true', ...extra,
});
const readPlan = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks;
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task('t1'), task('t2', { skills: ['pdf'] })] }],
}));
const saved = { ...process.env };
try {
  delete process.env.NATIV_RUN_ID;
  process.env.NATIV_AGENT_ID = 'me';

  assert.deepEqual(validateMasterPlanTask(task('t1', { skills: ['a', 'b'] }), 'task').length, 0);
  assert.ok(validateMasterPlanTask(task('t1', { skills: 'a' }), 'task').some((e) => /skills/.test(e)));

  const set = editPlanDirect(root, { taskId: 't1', skills: ['pdf', 'xlsx'], reason: 'needs them' });
  assert.equal(isRefusal(set), false);
  assert.deepEqual(readPlan()[0].skills, ['pdf', 'xlsx']);
  const entry = listDigest(root, {}).value.entries[0];
  assert.equal(undoDigestEntry(root, entry.id, 'Ann').ok, true);
  assert.equal('skills' in readPlan()[0], false);

  const clear = editPlanDirect(root, { taskId: 't2', skills: [], reason: 'none now' });
  assert.equal(isRefusal(clear), false);
  assert.equal('skills' in readPlan()[1], false);
  const clearEntry = listDigest(root, {}).value.entries[0];
  assert.equal(undoDigestEntry(root, clearEntry.id, 'Ann').ok, true);
  assert.deepEqual(readPlan()[1].skills, ['pdf']);

  const exitBefore = process.exitCode;
  const log = console.log;
  console.log = () => {};
  try {
    await runPlanEdit('t1', root, { skills: ' pdf, xlsx ,,', reason: 'parse' });
    assert.deepEqual(readPlan()[0].skills, ['pdf', 'xlsx']);
    await runPlanEdit('t1', root, { notes: 'n', reason: 'untouched' });
    assert.deepEqual(readPlan()[0].skills, ['pdf', 'xlsx']);
    await runPlanEdit('t1', root, { skills: '', reason: 'clear' });
    assert.equal('skills' in readPlan()[0], false);
  } finally {
    console.log = log;
    process.exitCode = exitBefore;
  }

  const add = await addTask(
    { title: 'New', root, options: { verify: 'true', skills: 'pdf, xlsx,pdf' } },
    { planCheck: () => null },
  );
  assert.equal(add.ok, true);
  const added = readPlan().find((t) => t.title === 'New');
  assert.deepEqual(added.skills, ['pdf', 'xlsx']);
} finally {
  process.env = saved;
}
console.log('test-task-skills-field: ok');
