import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lessonsMine } from '../src/commands/lessons.ts';
import { candidatesFile } from '../src/core/lessons/miner.ts';
import { saveCandidates, loadCandidates } from '../src/core/lessons/candidates.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lessons-cmd-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
const task = (id, files) => ({ id, title: id, targetFiles: files, status: 'pending' });
const plan = { milestones: [{ id: 'm1', name: 'm', status: 'active', tasks: [
  task('n', ['src/x.ts']), task('g', ['AGENTS.md']),
] }] };
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
const cand = (id, kind, taskId) => ({
  id, fingerprint: id, kind, area: 'src/', role: 'backend', codes: [], confidence: 0.8,
  evidence: [{ taskId, eventId: 'e' + id }], firstAt: new Date().toISOString(), lastAt: new Date().toISOString(), status: 'open',
});
fs.mkdirSync(path.dirname(candidatesFile(root)), { recursive: true });
saveCandidates(candidatesFile(root), { rejected: {}, candidates: [
  cand('a', 'violation', 'n'), cand('b', 'finding', 'g'),
] });
const cards = [];
const result = await lessonsMine(root, {
  complete: async () => 'Keep x small.',
  routeDeps: { openCard: (_r, i) => cards.push(i) },
});
assert.equal(result.filed, 1);
assert.equal(result.drafted, 0);
assert.equal(result.open, 2);
assert.equal(cards.length, 1);
const saved = loadCandidates(candidatesFile(root)).candidates;
assert.ok(saved.find((c) => c.id === 'b').routedAt);
console.log('test-lessons-command ok');
