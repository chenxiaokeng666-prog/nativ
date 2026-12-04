import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('--- Starting Lane Provider Verification ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (p) => pathToFileURL(path.join(repoRoot, 'dist', p)).href;
const { attachActivityLog } = await import(dist('runner/activity-bridge.js'));
const { readEvents } = await import(dist('core/activity/event-log.js'));
const { foldLanes } = await import(dist('core/activity/lanes.js'));

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-lane-prov-')));
fs.mkdirSync(path.join(root, '.ai'));
const plan = { version: '1.0.0', projectName: 'p', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm1', milestones: [] };
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));

const sup = new EventEmitter();
attachActivityLog(sup, root);
sup.emit('runner_status', {
  runId: 'r1', taskId: 'task-1', status: 'running', engine: 'native', model: 'gpt-x',
  provider: 'openai', thinking: { effort: 'high' }, exitCode: null, timedOut: false,
  error: null, verification: null,
});

const list = readEvents(root).events;
assert.equal(list[0].lane.provider, 'openai');
assert.equal(list[0].lane.effort, 'high');

const now = Date.now();
const lanes = foldLanes(list, plan, now, { windowMinutes: 60 });
assert.equal(lanes[0].provider, 'openai');
assert.equal(lanes[0].effort, 'high');
assert.equal(lanes[0].model, 'gpt-x');

// An older event without provider or effort folds to null.
const old = { v: 1, at: new Date(now).toISOString(), src: 'runner', lane: { id: 'run:r0', runId: 'r0', model: 'm' },
  kind: 'run', data: { runId: 'r0', status: 'running', engine: 'cli' } };
const oldLane = foldLanes([old], plan, now, { windowMinutes: 60 })[0];
assert.equal('provider' in oldLane, false);
assert.equal('effort' in oldLane, false);
assert.equal(oldLane.model, 'm');

console.log('PASS');
