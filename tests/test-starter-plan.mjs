// The starter task only checks the environment. The gate refuses a task that changed none of
// its targetFiles, so task-01 must list none (verify-only) or it can never complete.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SAMPLES = {
  PROJECT_NAME: 'sample-app',
  TIMESTAMP: '2026-01-01T00:00:00.000Z',
  VERIFICATION_COMMAND: 'npm test',
};

const templateUrl = new URL('../templates/dot-ai/master_plan.json', import.meta.url);
const template = readFileSync(templateUrl, 'utf8');
const filled = template.replace(/\{\{(\w+)\}\}/g, (_, name) => {
  assert.ok(Object.hasOwn(SAMPLES, name), `no sample value for the {{${name}}} placeholder`);
  return SAMPLES[name];
});
const plan = JSON.parse(filled);
const task = plan.milestones.flatMap((m) => m.tasks).find((t) => t.id === 'task-01');
assert.ok(task, 'the starter plan has task-01');
assert.deepEqual(task.targetFiles, [], 'task-01 is verify-only, so its targetFiles is empty');
console.log('starter plan ok');
