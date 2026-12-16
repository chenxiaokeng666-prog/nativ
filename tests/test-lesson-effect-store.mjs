import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  proposeLearning, decideLearning, undoLesson, restoreApproved, learningsForTask, loadLearnings,
} from '../src/modules/learning/index.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'effect-store-'));
const l = proposeLearning(root, { insight: 'keep it small' });
assert.equal(l.effect, undefined);
const approved = decideLearning(root, l.id, 'approved');
assert.equal(approved.effect.deliveries, 0);
assert.equal(approved.effect.decidedAt, approved.decidedAt);
const task = { assignedSubagent: 'backend', targetFiles: ['src/a.ts'] };
assert.equal(learningsForTask(root, task).length, 1);
decideLearning(root, l.id, 'expired');
assert.equal(loadLearnings(root).learnings[0].status, 'expired');
assert.equal(learningsForTask(root, task).length, 0);
assert.equal(undoLesson(root, l.id, 'expired', restoreApproved), null);
assert.equal(loadLearnings(root).learnings[0].status, 'approved');
assert.equal(learningsForTask(root, task).length, 1);
const r = proposeLearning(root, { insight: 'other' });
assert.equal(decideLearning(root, r.id, 'rejected').effect, undefined);
console.log('ok');
