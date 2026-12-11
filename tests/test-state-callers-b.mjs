// App services read and write external state from root, subfolder and linked worktree.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-b';
delete process.env.NATIV_RUN_ID;
const state = await import('../src/modules/state/index.ts');
const { addFinding } = await import('../src/app/finding.ts');
const { proposeLesson } = await import('../src/app/learn.ts');
const { readScorecard } = await import('../src/app/scorecard.ts');
const { startTask } = await import('../src/app/task-start.ts');

const planFile = state.statePath(state.resolveState(p.repo), 'plan');
const task = (id) => ({ id, title: id, description: 'd', assignedSubagent: 'backend',
  dependencies: [], targetFiles: ['a.ts'], status: 'pending', verificationCommand: 'true' });
const plan = { projectName: 'x', milestones: [{ id: 'm1', title: 'm', status: 'active',
  tasks: ['t1', 't2', 't3', 't4'].map(task) }] };
fs.mkdirSync(path.dirname(planFile), { recursive: true });
fs.writeFileSync(planFile, JSON.stringify(plan));

fs.mkdirSync(path.join(p.repo, 'sub'));
const wt = path.join(p.tmp, 'wt');
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'w');
const dirs = [p.repo, path.join(p.repo, 'sub'), wt];
const deps = { planCheck: async () => ({ ok: true }), queueOwnsLoop: () => false };

let n = 0;
for (const dir of dirs) {
  const f = addFinding({ dir, taskId: 't1', kind: 'defect', severity: 'low' });
  assert.equal(f.ok, true, `finding from ${dir}`);
  const l = proposeLesson({ dir, insight: `lesson ${n++}` });
  assert.equal(l.ok, true, `learn from ${dir}`);
  const s = readScorecard(dir);
  assert.ok(s.scorecard, `scorecard from ${dir}`);
}
const started = await startTask({ taskId: 't1', root: wt, skipPlanCheck: true, force: true }, deps);
assert.equal(started.ok, true, JSON.stringify(started));
assert.equal(JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].tasks[0].status, 'in_progress');

for (const d of [p.repo, wt]) {
  assert.equal(fs.existsSync(path.join(d, '.ai')), false, `no .ai in ${d}`);
  assert.equal(fs.existsSync(path.join(d, '.nativ')), false, `no .nativ in ${d}`);
}
p.cleanup();
console.log('state callers b ok');
