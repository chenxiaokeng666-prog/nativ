import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { nextTask } from '../src/app/index.ts';
import { setSetting } from '../src/core/settings/set.ts';
import { catalogFor } from '../src/modules/execution/index.ts';

console.log('--- routing catalog ---');
delete process.env.NATIV_AGENT_ID;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-routing-cat-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const task = {
  id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: '', verificationKind: 'unit', notes: '',
};
const plan = {
  version: '1.0.0', projectName: 'r', lastUpdated: 'x', overallStatus: 'in_progress',
  activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
};
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));

const parts = {
  roleGuide: () => '', contractSlice: () => '', specSlices: () => ({ slices: [], warnings: [] }),
  style: () => ({ warnings: [] }), priorEscalations: () => [],
  model: async () => 'big',
  brief: async () => ({ worktree: null, rules: [] }),
};
const make = (model, n, cost) => Array.from({ length: n }, () => ({
  role: 'backend', model, kind: 'unit', firstTry: true, costUsd: cost,
}));
const attempts = () => [...make('big', 10, 2), ...make('small', 10, 0.5)];

let reads = 0;
const listing = (models, extra = {}) => async () => {
  reads += 1;
  return { models, source: 'cache', fetchedAt: 'x', access: {}, locked: false, ...extra };
};
const model = (id, locked) => ({ id, label: id, efforts: null, tier: 1, locked });
const run = async (check) => {
  const routing = { attempts, catalog: catalogFor(dir, { check }) };
  const next = await nextTask({ root: dir, json: true, taskId: 't1', routing }, parts);
  assert.equal(next.ok && next.state, 'ready');
  return next.taskJson.recommendedModel;
};

// routing.auto off: no list is read
assert.equal(await run(listing([model('big'), model('small')])), 'big');
assert.equal(reads, 0, 'no provider call with routing.auto off');

setSetting(dir, 'routing.auto', 'true');
assert.equal(await run(listing([model('big'), model('small')])), 'small', 'known model switches');
assert.equal(await run(listing([model('big')])), 'big', 'unknown model');
assert.equal(await run(listing([model('big'), model('small', true)])), 'big', 'locked model');
assert.equal(await run(listing([model('big'), model('small')], { locked: true })), 'big', 'locked provider');
assert.equal(
  await run(listing([], { locked: true, failed: true })), 'big', 'failed list leaves the model',
);
assert.equal(reads, 5);
console.log('routing catalog ok');
