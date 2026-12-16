import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { updateLessonEffects } from '../src/app/task-gate.ts';
import { appendEvent } from '../src/modules/insights/index.js';
import { proposeLearning, decideLearning, loadLearnings } from '../src/modules/learning/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-effect-'));
const ev = (taskId, kind, data) => appendEvent(root, {
  v: 1, at: new Date().toISOString(), src: 'cli', lane: { id: 'cli:t' },
  task: { id: taskId, via: 'command' }, kind, data,
});
const lesson = proposeLearning(root, { insight: 'Use the helper' });
decideLearning(root, lesson.id, 'approved');
const effect = () => loadLearnings(root).learnings.find((l) => l.id === lesson.id).effect;

// A task with no delivery leaves the lesson alone.
ev('t-none', 'verify', { pass: true, durationMs: 1, exitCode: 0 });
updateLessonEffects(root, 't-none', true);
assert.equal(effect().deliveries, 0);

// First attempt of a delivered task counts once.
ev('t-1', 'task', { action: 'next', learningsDelivered: [lesson.id] });
ev('t-1', 'verify', { pass: true, durationMs: 1, exitCode: 0 });
updateLessonEffects(root, 't-1', true);
assert.equal(effect().deliveries, 1);
assert.equal(effect().firstTryWith, 1);

// A later attempt of the same task is ignored.
ev('t-1', 'verify', { pass: true, durationMs: 1, exitCode: 0 });
updateLessonEffects(root, 't-1', true);
assert.equal(effect().deliveries, 1);

// A failed first attempt counts as not first try.
ev('t-2', 'task', { action: 'next', learningsDelivered: [lesson.id] });
ev('t-2', 'verify', { pass: false, durationMs: 1, exitCode: 1 });
updateLessonEffects(root, 't-2', false);
assert.equal(effect().deliveries, 2);
assert.equal(effect().firstTryWith, 0.5);
console.log('lesson effect update ok');
