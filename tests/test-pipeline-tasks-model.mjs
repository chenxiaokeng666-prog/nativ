import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handlePipelineTasks } from '../dist/server/routes/task-routes.js';

// Run with `npm run build && npx tsx tests/test-pipeline-tasks-model.mjs`.
console.log('--- GET /api/pipeline/tasks gives each task its planned model ---');

const task = (id, role) => ({
  id, title: id, status: 'pending', assignedSubagent: role, dependencies: [], targetFiles: [],
  verificationCommand: 'true', notes: '', acceptanceCriteria: [], complexity: 'standard',
});

function project(roles) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-tasks-model-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  const plan = {
    projectName: 'p', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
      task('task-1', 'backend'), task('task-2', 'documenter'),
    ] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  if (roles) {
    fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify({ roles }));
  }
  return dir;
}

const modelsOf = (dir) => {
  const tasks = handlePipelineTasks(dir).milestones[0].tasks;
  return Object.fromEntries(tasks.map((t) => [t.id, t.recommendedModel]));
};

const set = project({
  worker: { provider: 'claude-cli', model: 'mid', effort: 'high' },
  documenter: { provider: 'claude-cli', model: 'small', effort: 'low' },
});
assert.deepEqual(modelsOf(set), { 'task-1': 'mid', 'task-2': 'small' });
console.log('ok worker and documenter tasks');

const bare = project();
assert.deepEqual(modelsOf(bare), { 'task-1': null, 'task-2': null });
console.log('ok role without a model');

const partial = project({ worker: { provider: 'claude-cli', model: 'mid', effort: 'high' } });
assert.deepEqual(modelsOf(partial), { 'task-1': 'mid', 'task-2': null });
console.log('ok one role set, the other not');
