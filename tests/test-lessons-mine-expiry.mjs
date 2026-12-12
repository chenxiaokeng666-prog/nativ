import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { proposeLearning, decideLearning, loadLearnings, learningsPath } from '../src/modules/learning/index.ts';
import { lessonsMine } from '../src/commands/lessons.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mine-expiry-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
const plan = { milestones: [{ id: 'm1', name: 'm', status: 'active', tasks: [
  { id: 't', title: 't', targetFiles: ['src/x.ts'], status: 'pending' },
] }] };
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));

const lesson = proposeLearning(root, { insight: 'no gain one' });
decideLearning(root, lesson.id, 'approved');
const file = learningsPath(root);
const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
const entry = doc.learnings.find((x) => x.id === lesson.id);
entry.effect.deliveries = 10;
entry.effect.firstTryWith = 0.3;
entry.effect.firstTryBaseline = 0.5;
entry.effect.lastDeliveredAt = new Date().toISOString();
fs.writeFileSync(file, JSON.stringify(doc));

const result = await lessonsMine(root, {
  complete: async () => 'Keep x small.',
  routeDeps: { openCard: () => {} },
});
const saved = loadLearnings(root).learnings.find((x) => x.id === lesson.id);
assert.equal(saved.status, 'expired');
assert.equal(result.expired, 1);
console.log('test-lessons-mine-expiry ok');
