// Held proposals point the owner at approve; only unreviewed ones point at nativ review.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPlanList } from '../dist/commands/plan.js';
import { runLearnList } from '../dist/commands/learn.js';
import { planChangesPath, proposePlanChange } from '../dist/core/plan-changes.js';
import { learningsPath, proposeLearning } from '../dist/core/learnings.js';

console.log('--- Starting Held Proposals List Tests ---');

const HELD_REVIEW = {
  id: 'rv-0001', at: '2026-12-16T00:00:00.000Z', role: 'architect', model: 'none',
  verdict: 'human', reason: 'needs-owner', held: true,
};

const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'pending', verificationCommand: 'true',
});

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-held-list-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    version: '1.0.0', projectName: 'p', status: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{
      id: 'm1', name: 'm', status: 'in_progress', tasks: [task('task-1'), task('task-2')],
    }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

// Stamps the review state the reviewer leaves when it holds a record for the owner.
function hold(file, key, id) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc[key].find((r) => r.id === id).review = HELD_REVIEW;
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
}

async function capture(fn) {
  const out = [];
  const log = console.log;
  console.log = (...a) => out.push(a.join(' '));
  try {
    await fn();
  } finally {
    console.log = log;
  }
  return out.join('\n');
}

const dir = makeProject();
try {
  // Plan list: one unreviewed change waits for review, the held one names the owner's command
  const open = proposePlanChange(dir, { taskId: 'task-1', notes: 'first', reason: 'r1' });
  const held = proposePlanChange(dir, { taskId: 'task-2', notes: 'second', reason: 'r2' });
  assert.ok(open.id && held.id, 'both plan changes are stored');
  hold(planChangesPath(dir), 'changes', held.id);

  let out = await capture(() => runPlanList(dir));
  assert.ok(out.includes('1 waiting for review: nativ review'), out);
  assert.ok(out.includes(`1 held for you: nativ plan approve ${held.id}`), out);
  assert.ok(!out.includes(`nativ plan approve ${open.id}`), 'the unreviewed change is not the owner\'s');
  console.log('✔ plan list: held change shows the approve command, the other waits for review');

  hold(planChangesPath(dir), 'changes', open.id);
  out = await capture(() => runPlanList(dir));
  assert.ok(!out.includes('waiting for review'), 'no review line when every change is held');
  const both = `2 held for you: nativ plan approve ${open.id}; nativ plan approve ${held.id}`;
  assert.ok(out.includes(both), out);
  console.log('✔ plan list: every held change is named');

  // Learn list: the same split for lessons
  const lesson = proposeLearning(dir, { insight: 'Use short names' });
  const heldLesson = proposeLearning(dir, { insight: 'Keep one component per file' });
  hold(learningsPath(dir), 'learnings', heldLesson.id);

  out = await capture(() => runLearnList(dir));
  assert.ok(out.includes('1 waiting for review: nativ review'), out);
  assert.ok(out.includes(`1 held for you: nativ learn approve ${heldLesson.id}`), out);
  assert.ok(!out.includes(`nativ learn approve ${lesson.id}`), 'the unreviewed lesson is not the owner\'s');
  console.log('✔ learn list: held lesson shows the approve command, the other waits for review');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('All held proposals list tests passed.');
