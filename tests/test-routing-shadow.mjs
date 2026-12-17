import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { nextTask } from '../src/app/index.ts';
import { setSetting } from '../src/core/settings/set.ts';
import { readEvents } from '../src/core/activity/event-log.ts';
import { routingReport, renderRouting } from '../src/core/routing-shadow.ts';

console.log('--- routing shadow ---');
delete process.env.NATIV_AGENT_ID;

const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: '', verificationKind: 'unit', notes: '',
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-routing-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const plan = {
  version: '1.0.0', projectName: 'r', lastUpdated: 'x', overallStatus: 'in_progress',
  activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task('t1'), task('t2')] }],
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
const catalog = (models, locked = false) => async () => ({
  models: models.map((id) => ({ id, label: id, efforts: null, tier: 1 })), locked,
});
const run = async (taskId, routing) => {
  const next = await nextTask({ root: dir, json: true, taskId, routing }, parts);
  assert.equal(next.ok && next.state, 'ready');
  return next.taskJson.recommendedModel;
};
const shadows = () => readEvents(dir).events
  .filter((e) => e.kind === 'task' && e.data.action === 'routing_shadow').map((e) => e.data);

// off by default: the configured model stays; the shadow records both
const known = { attempts, catalog: catalog(['big', 'small']) };
assert.equal(await run('t1', known), 'big');
assert.deepEqual(
  shadows(),
  [{ action: 'routing_shadow', taskId: 't1', role: 'backend', model: 'big', pick: 'small' }],
);
await run('t1', known);
assert.equal(shadows().length, 1, 'one record per task');

const report = routingReport(readEvents(dir).events, attempts());
assert.deepEqual(report, {
  withPick: 1, samePick: 0, differing: 1, wouldPass: { passed: 10, of: 10, percent: 100 },
});
assert.match(renderRouting(report), /would have passed first try, other 1: 100%/);

// on: the pick is used
setSetting(dir, 'routing.auto', 'true');
assert.equal(await run('t1', known), 'small');

// unknown to the provider, or a locked provider: no change
assert.equal(await run('t1', { attempts, catalog: catalog(['big']) }), 'big');
assert.equal(await run('t1', { attempts, catalog: catalog(['big', 'small'], true) }), 'big');

// null pick: no change, recorded as null, reported as not enough data
assert.equal(await run('t2', { attempts: () => [], catalog: catalog(['big', 'small']) }), 'big');
assert.equal(shadows().find((s) => s.taskId === 't2').pick, null);
const none = routingReport(readEvents(dir).events.filter((e) => e.data.taskId === 't2'), []);
assert.equal(none.withPick, 0);
assert.match(renderRouting(none), /not enough data/);
console.log('routing shadow ok');
