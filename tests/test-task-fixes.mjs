import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

console.log('--- Starting Task Fixes Verification ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(repoRoot, 'bin', 'cli.js');
const execFileAsync = promisify(execFile);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-fixes-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const old = { id: 'task-01', title: 'Old', description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [], status: 'pending', verificationCommand: '', notes: '' };
const plan = {
  version: '1.0.0', projectName: 'fixes', lastUpdated: new Date().toISOString(), overallStatus: 'in_progress',
  activeMilestoneId: 'm1', milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [old] }],
};
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));

async function add(flags) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [cliPath, 'task', 'add', 'Fix', dir, '--json', ...flags], { timeout: 60000 });
    return JSON.parse(stdout);
  } catch (err) {
    return JSON.parse(String(err.stdout || '{}'));
  }
}

try {
  const ok = await add(['--fixes', 'task-01:regression', '--fixes', 'task-01:gap']);
  assert.deepEqual(ok.task.fixes, [
    { taskId: 'task-01', reason: 'regression' },
    { taskId: 'task-01', reason: 'gap' },
  ]);
  assert.equal((await add(['--fixes', 'task-99:gap'])).error.code, 'UNKNOWN_FIXES_TASK');
  assert.equal((await add(['--fixes', 'task-01:oops'])).error.code, 'INVALID_FIXES');
  const { stdout } = await execFileAsync(process.execPath, [cliPath, 'task', 'show', ok.task.id, dir, '--json']);
  assert.equal(JSON.parse(stdout).fixes.length, 2);
  console.log('Task fixes verification passed.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
