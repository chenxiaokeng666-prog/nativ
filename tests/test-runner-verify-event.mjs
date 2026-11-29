// The runner gate writes one verify event per run, on the run lane.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (rel) => import(pathToFileURL(path.join(repo, 'dist', rel)).href);
const tmpBase = fs.realpathSync(os.tmpdir());
process.env.GIT_CEILING_DIRECTORIES = tmpBase;

const { runTaskVerificationStep } = await dist('runner/run-lifecycle.js');
const { readEvents } = await dist('core/activity/event-log.js');

const made = [];
async function gate(command) {
  const dir = fs.mkdtempSync(path.join(tmpBase, 'nativ-rve-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'));
  const task = {
    id: 'task-01', title: 'T', description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: [], status: 'in_progress', verificationCommand: command, notes: '',
  };
  const plan = {
    version: '1.0.0', projectName: 'rve', lastUpdated: '2026-01-01T00:00:00.000Z',
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  const record = { runId: 'run-abc', taskId: 'task-01', worktreeDir: dir, status: 'running', verification: null };
  const outcome = await runTaskVerificationStep(dir, { record }, task, () => {}, () => {});
  const verifies = readEvents(dir).events.filter((e) => e.kind === 'verify');
  return { outcome, verifies };
}

try {
  const pass = await gate('node -e "process.exit(0)"');
  assert.equal(pass.outcome, 'pass');
  assert.equal(pass.verifies.length, 1, 'one event per pass');
  assert.equal(pass.verifies[0].data.pass, true);
  assert.equal(pass.verifies[0].lane.id, 'run:run-abc');
  assert.equal(pass.verifies[0].lane.runId, 'run-abc');
  assert.equal(pass.verifies[0].src, 'runner');

  const fail = await gate('node -e "process.exit(3)"');
  assert.equal(fail.outcome, 'fail');
  assert.equal(fail.verifies.length, 1, 'one event per fail');
  assert.equal(fail.verifies[0].data.pass, false);
  assert.equal(fail.verifies[0].data.exitCode, 3);
  assert.equal(fail.verifies[0].lane.id, 'run:run-abc');
  console.log('runner verify event tests passed');
} finally {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
}
