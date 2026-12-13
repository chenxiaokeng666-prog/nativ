import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eventsDir } from '../dist/core/activity/event-log.js';
import { buildScorecard } from '../dist/commands/scorecard.js';
import { renderScorecard, renderTaskScore } from '../dist/commands/scorecard-render.js';

console.log('--- Scorecard command ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-scorecmd-'));
fs.mkdirSync(path.join(root, '.ai'));
const task = (id) => ({ id, title: id, targetFiles: [], status: 'completed' });
const plan = {
  milestones: [
    { id: 'm1', tasks: [task('t1'), task('t2')] },
    { id: 'm2', tasks: [task('t3')] },
  ],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));
const dir = eventsDir(root);
fs.mkdirSync(dir, { recursive: true });
const verify = (id, at, pass) => ({
  v: 1, at, kind: 'verify', src: 'cli', lane: { id: 'main', role: 'backend' }, task: { id },
  data: { pass, durationMs: 5 },
});
// A worktree hold by the backend lane gives each task a doer.
const hold = (id, at) => ({
  v: 1, at, kind: 'agent', src: 'hook', lane: { id: 'main', role: 'backend' },
  task: { id, via: 'worktree' }, data: { phase: 'start' },
});
const events = [
  hold('t1', '2026-01-01T00:00:00.000Z'),
  hold('t2', '2026-01-02T00:00:00.000Z'),
  hold('t3', '2026-01-03T00:00:00.000Z'),
  verify('t1', '2026-01-01T01:00:00.000Z', true),
  verify('t2', '2026-01-02T01:00:00.000Z', false),
  verify('t3', '2026-01-03T01:00:00.000Z', true),
];
const seg = path.join(dir, 'events-2026-01-03-00.jsonl');
fs.writeFileSync(seg, events.map((e) => JSON.stringify(e) + '\n').join(''));

const all = buildScorecard(root, {});
assert.ok(all.scorecard);
assert.equal(all.scorecard.by, 'both');
assert.ok(all.scorecard.notMeasured.includes('main session tokens'));
for (const by of ['role', 'model']) {
  assert.equal(buildScorecard(root, { by }).scorecard.by, by);
}
assert.ok(buildScorecard(root, { by: 'x' }).error);
assert.ok(buildScorecard(root, { since: 'yesterday' }).error);
assert.ok(buildScorecard(root, { milestone: 'nope' }).error);

const total = (r) => Math.max(0, ...r.scorecard.groups.map((g) => g.tasks));
assert.equal(total(buildScorecard(root, { milestone: 'm2' })), 1);
assert.equal(total(buildScorecard(root, { since: '2026-01-03' })), 1);

const one = buildScorecard(root, { task: 't2' });
assert.equal(one.task.attempts.length, 1);
assert.equal(one.task.attempts[0].class, 'fail');
assert.ok(buildScorecard(root, { task: 'zzz' }).error);

// Counts beside rates, percentages only from 5, no "best" labels.
const text = renderScorecard(all.scorecard);
assert.match(text, /first try 2 of 3(?! \()/);
assert.match(text, /Not measured: main session tokens/);
assert.doesNotMatch(text, /best/i);
assert.match(renderTaskScore(one.task), /attempt 1: fail/);

const sentence = 'It never counts toward a model.';
assert.doesNotMatch(text, /Not recorded/, 'empty bucket renders no row');
const withMissing = { ...all.scorecard, notRecorded: { count: 2, taskIds: ['a', 'b'] } };
const missText = renderScorecard(withMissing);
assert.match(missText, /Not recorded: 2 tasks/);
assert.ok(missText.includes(sentence));
assert.doesNotMatch(missText.split('Not recorded:')[1], /unknown/);

fs.rmSync(root, { recursive: true, force: true });
console.log('Scorecard command OK');
