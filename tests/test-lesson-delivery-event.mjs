// task next records the lessons it delivered in a task event.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-d';
delete process.env.NATIV_RUN_ID;
const state = await import('../src/modules/state/index.ts');
const { nextTask } = await import('../src/app/task-read-next.ts');
const { proposeLearning, decideLearning } = await import('../src/modules/learning/index.ts');
const { readEvents } = await import('../src/modules/insights/index.ts');

const task = (id) => ({ id, title: id, description: 'd', assignedSubagent: 'backend',
  dependencies: [], targetFiles: ['a.ts'], status: 'pending', verificationCommand: 'true' });
const plan = { projectName: 'x', activeMilestoneId: 'm1', milestones: [{ id: 'm1', name: 'm',
  status: 'active', tasks: [task('t1')] }] };
const planFile = state.statePath(state.resolveState(p.repo), 'plan');
fs.mkdirSync(path.dirname(planFile), { recursive: true });
fs.writeFileSync(planFile, JSON.stringify(plan));

const parts = {
  roleGuide: () => '', contractSlice: () => '', specSlices: () => ({ slices: [], warnings: [] }),
  style: () => ({ warnings: [] }), priorEscalations: () => [],
  model: async () => null, brief: async () => ({ worktree: null, rules: [] }),
};
const deliveries = () => readEvents(p.repo).events
  .filter((e) => e.kind === 'task' && e.data.learningsDelivered);

const none = await nextTask({ root: p.repo, json: true }, parts);
assert.equal(none.ok, true);
assert.equal(deliveries().length, 0, 'no event without lessons');

const lesson = proposeLearning(p.repo, { insight: 'use dist in plain node tests' });
decideLearning(p.repo, lesson.id, 'approved');
const got = await nextTask({ root: p.repo, json: true }, parts);
assert.deepEqual(got.learnings.map((l) => l.id), [lesson.id]);
const events = deliveries();
assert.equal(events.length, 1);
assert.deepEqual(events[0].data.learningsDelivered, [lesson.id]);
assert.equal(events[0].task.id, 't1');

p.cleanup();
console.log('lesson delivery event ok');
