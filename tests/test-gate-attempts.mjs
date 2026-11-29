import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runTaskComplete } from '../dist/commands/task.js';
import { humanOnlyRelease } from '../dist/core/attempts.js';
import { loadLedger } from '../dist/governor/store.js';
import { runTaskReclaim } from '../dist/commands/task/task-reclaim.js';

console.log('--- Gate attempt counter ---');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-attempts-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const t = (id, cmd) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status: 'in_progress', verificationCommand: cmd,
});
const plan = {
  version: '1.0.0', projectName: 'at', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [
    t('bad', 'node -e "process.exit(2)"'),
    t('abort', 'node -e "process.exit(134)"'),
    t('real', 'node -e "process.exit(2)"'),
  ] }],
};
const planFile = path.join(dir, '.ai', 'master_plan.json');
fs.writeFileSync(planFile, JSON.stringify(plan));
const status = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks[0].status;
const logs = [console.log, console.error];
const savedAgent = process.env.NATIV_AGENT_ID;
process.env.NATIV_AGENT_ID = 'a1';
try {
  console.log = () => {};
  console.error = () => {};
  for (let i = 1; i <= 3; i++) {
    await runTaskComplete('bad', dir);
    process.exitCode = undefined;
    assert.equal(status(), i < 3 ? 'in_progress' : 'blocked', `after failure ${i}`);
    assert.equal(humanOnlyRelease(dir, 'bad'), i === 3);
  }
  const taskStatus = (id) => JSON.parse(fs.readFileSync(planFile, 'utf8'))
    .milestones[0].tasks.find((x) => x.id === id).status;
  const failures = (id) => loadLedger(dir)[id]?.verifyFailures ?? 0;
  for (let i = 0; i < 4; i++) {
    await runTaskComplete('abort', dir);
    process.exitCode = undefined;
  }
  assert.equal(taskStatus('abort'), 'in_progress');
  assert.equal(failures('abort'), 0);
  for (let i = 0; i < 2; i++) {
    await runTaskComplete('real', dir);
    process.exitCode = undefined;
  }
  assert.equal(failures('real'), 2);
  await runTaskReclaim('real', dir);
  process.exitCode = undefined;
  assert.equal(failures('real'), 0);
} finally {
  [console.log, console.error] = logs;
  process.env.NATIV_AGENT_ID = savedAgent;
  if (savedAgent === undefined) delete process.env.NATIV_AGENT_ID;
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('  ✔ the third failed check blocks the task and needs a person');
