import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { nextTask, listTasks, showTask } from '../src/app/index.ts';

console.log('--- task read use cases return data ---');
delete process.env.NATIV_AGENT_ID;

const task = (id, extra = {}) => ({
  id, title: `Task ${id}`, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: '', notes: '', ...extra,
});

function makeProject(active, milestones) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-app-read-'));
  fs.mkdirSync(path.join(dir, '.ai', 'archive'), { recursive: true });
  const plan = {
    version: '1.0.0', projectName: 'app', lastUpdated: 'x', overallStatus: 'in_progress',
    activeMilestoneId: active, milestones,
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  const old = { tasks: [task('t0', { status: 'completed' })] };
  fs.writeFileSync(path.join(dir, '.ai', 'archive', 'm1.json'), JSON.stringify(old));
  return dir;
}

const parts = {
  roleGuide: () => 'guide', contractSlice: () => 'slice',
  specSlices: () => ({ slices: [], warnings: [] }),
  style: () => ({ warnings: [] }),
  priorEscalations: () => [],
  model: async () => 'm-model',
  brief: async () => ({ worktree: null, rules: [] }),
};

const archived = {
  id: 'm1', name: 'Old', status: 'completed', tasks: [],
  archived: { file: '.ai/archive/m1.json', taskIds: ['t0'], summary: 's' },
};
const dir = makeProject('m2', [
  archived,
  {
    id: 'm2', name: 'Two', status: 'in_progress',
    tasks: [task('t1', { status: 'completed' }), task('t2', { dependencies: ['t1'] })],
  },
  { id: 'm3', name: 'Empty', status: 'pending', tasks: [] },
]);

const next = await nextTask({ root: dir, json: true }, parts);
assert.equal(next.ok && next.state, 'ready');
assert.equal(next.task.id, 't2');
assert.equal(next.taskJson.recommendedModel, 'm-model');
assert.equal(next.taskJson.roleGuide, 'guide');

const list = listTasks({ root: dir, available: true, brief: true }, parts);
assert.deepEqual(list.rows.map((r) => r.id), ['t2']);
assert.equal(listTasks({ root: dir, milestone: 'm3' }, parts).items.length, 0);

assert.equal(showTask({ root: dir, taskId: 't1' }).archived, false);
const old = showTask({ root: dir, taskId: 't0' });
assert.equal(old.archived, true);
assert.equal(old.json.milestoneId, 'm1');
const missing = showTask({ root: dir, taskId: 'nope' });
assert.deepEqual([missing.ok, missing.code], [false, 'not_found']);

const empty = makeProject('m3', [{ id: 'm3', name: 'Empty', status: 'in_progress', tasks: [] }]);
const waiting = await nextTask({ root: empty }, parts);
assert.equal(waiting.state, 'waiting');
const none = makeProject('m3', [{ id: 'm3', name: 'Done', status: 'completed', tasks: [] }]);
assert.equal((await nextTask({ root: none }, parts)).state, 'all_done');

const noPlan = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-app-read-'));
assert.equal((await nextTask({ root: noPlan }, parts)).code, 'no_plan');
console.log('task read use cases ok');
