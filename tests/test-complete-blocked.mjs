import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTaskComplete } from '../dist/commands/task.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-blocked-'));
const marker = path.join(dir, 'ran.txt');
fs.mkdirSync(path.join(dir, '.ai'));
fs.writeFileSync(path.join(dir, '.ai', 'context.md'), '# Context\n');
const task = {
  id: 'task-b', title: 'T', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['x.js'], status: 'blocked', notes: '',
  verificationCommand: `node -e "require('fs').writeFileSync(process.argv[1],'x')" "${marker}"`,
};
const plan = {
  projectName: 'p', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  lastUpdated: new Date().toISOString(),
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task] }],
};
const planPath = path.join(dir, '.ai', 'master_plan.json');
fs.writeFileSync(planPath, JSON.stringify(plan, null, 2));
const read = () => JSON.parse(fs.readFileSync(planPath, 'utf8')).milestones[0].tasks[0];
const errors = [];
const origError = console.error;
console.error = (...a) => errors.push(a.join(' '));
try {
  await runTaskComplete('task-b', dir);
  console.error = origError;
  assert.equal(process.exitCode, 1);
  assert.equal(read().status, 'blocked');
  assert.equal(fs.existsSync(marker), false, 'no verification may run');
  assert.ok(errors.join('\n').includes('nativ task start task-b --force'));
  process.exitCode = 0;

  const released = read();
  released.status = 'in_progress';
  const p = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  p.milestones[0].tasks[0] = released;
  fs.writeFileSync(planPath, JSON.stringify(p, null, 2));
  await runTaskComplete('task-b', dir);
  assert.equal(read().status, 'completed');
  assert.equal(fs.existsSync(marker), true);
} finally {
  console.error = origError;
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('complete-blocked tests passed');
