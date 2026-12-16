import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyBatch } from '../dist/core/verifier.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-dropped-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const marker = path.join(dir, 'ran-dropped');
const task = (id, status, cmd) => ({
  id, title: id, assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.js'],
  status, verificationCommand: cmd, notes: '',
});
const plan = {
  projectName: 'dropped-fixture',
  overallStatus: 'in_progress',
  activeMilestoneId: 'm1',
  lastUpdated: new Date().toISOString(),
  milestones: [{
    id: 'm1', name: 'M1', status: 'in_progress',
    tasks: [
      task('task-ok', 'completed', 'node -e "process.exit(0)"'),
      task('task-gone', 'dropped',
        `node -e "require('fs').writeFileSync(${JSON.stringify(marker)},'x')"`),
    ],
  }],
};
plan.milestones[0].tasks[1].drop = { reason: 'obsolete', by: 'test' };
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan), 'utf8');

try {
  for (const opts of [{ milestoneId: 'm1' }, { all: true }, { taskId: 'task-gone' }]) {
    const batch = await verifyBatch(dir, { ...opts, isolation: 'none' });
    const gone = batch.tasks.find((t) => t.taskId === 'task-gone');
    assert.ok(gone, 'dropped task is listed');
    assert.equal(gone.result.skipped, true);
    assert.equal(gone.result.skipReason, 'dropped');
    assert.ok(batch.skipped >= 1);
    assert.equal(batch.failed, 0);
    assert.equal(fs.existsSync(marker), false, 'dropped command never ran');
    if (opts.milestoneId) {
      assert.equal(batch.passed, 1);
      assert.equal(batch.skipped, 1);
    }
  }
  console.log('PASS verify skips dropped tasks');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
