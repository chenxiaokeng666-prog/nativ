import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runPlanAgree } from '../dist/commands/plan.js';
import { readAgreement, goalCoversFiles } from '../dist/core/plan-agreement.js';

console.log('--- Starting Plan Goals Tests ---');

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plan-goals-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const task = { id: 'task-1', title: 't', description: '', assignedSubagent: 'backend',
    dependencies: [], targetFiles: [], status: 'pending', verificationCommand: 'true' };
  const plan = { version: '1.0.0', projectName: 'p', status: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'm1', status: 'pending', tasks: [task] }] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  return dir;
}

async function capture(fn) {
  const [log, error] = [console.log, console.error];
  console.log = () => {};
  console.error = () => {};
  process.exitCode = 0;
  try {
    await fn();
  } finally {
    console.log = log;
    console.error = error;
  }
  const code = process.exitCode;
  process.exitCode = 0;
  return code;
}

process.env.NATIV_HEADLESS_OVERRIDE = '1';
const dir = makeProject();

// goals saved
let code = await capture(() => runPlanAgree(dir, {
  yes: true,
  goal: ['G1=Fix login @ at sign@src/auth/,docs/*.md', 'G2=Docs@docs/**'],
}));
assert.equal(code, 0);
let rec = readAgreement(dir);
assert.deepEqual(rec.goals, [
  { id: 'G1', text: 'Fix login @ at sign', areas: ['src/auth/', 'docs/*.md'] },
  { id: 'G2', text: 'Docs', areas: ['docs/**'] },
]);

// areas cover files: every file must be inside an area
assert.equal(goalCoversFiles(dir, 'G1', ['src/auth/a.ts', 'docs/x.md']), true);
assert.equal(goalCoversFiles(dir, 'G1', ['src/auth/a.ts', 'src/other.ts']), false);
assert.equal(goalCoversFiles(dir, 'G9', ['src/auth/a.ts']), false);

// re-agree keeps goals unless new ones are given
code = await capture(() => runPlanAgree(dir, { yes: true }));
assert.equal(code, 0);
assert.equal(readAgreement(dir).goals.length, 2);
code = await capture(() => runPlanAgree(dir, { yes: true, goal: ['G3=New@lib/'] }));
assert.deepEqual(readAgreement(dir).goals.map((g) => g.id), ['G3']);

// goal validation: bad id, duplicate id, no area, no separator
for (const bad of [['X1=t@a/'], ['G1=t@a/', 'G1=u@b/'], ['G1=t@'], ['G1=t'], ['G1=t@ , ']]) {
  code = await capture(() => runPlanAgree(dir, { yes: true, goal: bad }));
  assert.equal(code, 1, bad.join('|'));
  assert.deepEqual(readAgreement(dir).goals.map((g) => g.id), ['G3'], 'record stays');
}

console.log('Plan goals tests passed');
