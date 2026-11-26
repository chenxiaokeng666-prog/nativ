// Review split: exports stay importable, and undo restores the exact dependency list.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runReviews } from '../dist/core/review/review-run.js';
import { settle } from '../dist/core/review/review-apply.js';
import { undoDigestEntry, childOf } from '../dist/core/review/undo.js';
import { planChange } from '../dist/core/review/undo-plan.js';
import { editPlanDirect } from '../dist/core/plan-changes.js';
import { listDigest } from '../dist/core/review-digest.js';

for (const f of [runReviews, settle, undoDigestEntry, childOf, planChange]) assert.equal(typeof f, 'function');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-split-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = (id, deps = []) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: deps, targetFiles: [],
  status: 'pending', verificationCommand: 'true',
});
const planFile = path.join(root, '.ai', 'master_plan.json');
const deps = () => JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks[0].dependencies;
fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
    task('t1', ['t3', 't2']), task('t2'), task('t3'), task('t4'),
  ] }],
}));

try {
  const start = ['t3', 't2'];
  const cases = [
    { addDependencies: ['t4'] },
    { removeDependencies: ['t3'] },
    { setDependencies: ['t4', 't2'] },
  ];
  for (const edit of cases) {
    const res = editPlanDirect(root, { taskId: 't1', reason: 'edit', ...edit });
    assert.ok(res.id, JSON.stringify(res));
    assert.notDeepEqual(deps(), start);
    const entry = listDigest(root).value.entries.find((e) => e.ref === res.id);
    const out = undoDigestEntry(root, entry.id, 'Ann');
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.deepEqual(deps(), start);
  }
  console.log('PASS review split and deps undo');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
