// Review and digest commands: output, filters, deny rules and the read-only MCP surface.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runDigestList, runDigestSeen, runReview } from '../dist/commands/review.js';
import { appendDigest } from '../dist/core/review-digest.js';
import { runReviews } from '../dist/core/review/review-run.js';
import { buildDesiredConfig } from '../dist/core/setup/config-merger.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-revcmd-'));
fs.mkdirSync(path.join(root, '.ai'));
const person = { kind: 'person', name: 'Ann', via: 'cli' };
appendDigest(root, { kind: 'lesson', ref: 'l1', summary: 'one', decision: 'approved', decider: person, undo: {} });
appendDigest(root, { kind: 'style', ref: 's1', summary: 'two', decision: 'rejected', decider: person, undo: {} });

function capture(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  try { fn(); } finally { console.log = orig; }
  return lines.join('\n');
}

function holdRoot(reason) {
  const r = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-revhold-'));
  fs.mkdirSync(path.join(r, '.ai'));
  const write = (n, v) => fs.writeFileSync(path.join(r, '.ai', n), JSON.stringify(v));
  write('master_plan.json', {
    version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [] }],
  });
  const review = { id: 'rv-1', at: 'x', role: 'architect', model: 'm', verdict: 'human', reason, held: true };
  write('learnings.json', { version: '1.0.0', learnings: [
    { id: 'learn-01', status: 'proposed', insight: 'Fact one', createdAt: '2026-01-01', review },
  ] });
  return r;
}

const readLesson = (r) =>
  JSON.parse(fs.readFileSync(path.join(r, '.ai', 'learnings.json'), 'utf8')).learnings[0];
const reply = (text) => ({ complete: async () => ({ provider: 'fake', model: 'm', text }) });
const approve = JSON.stringify({ verdict: 'approve', reason: 'fits', note: 'ok' });

async function checkRetryHolds() {
  for (const reason of ['unclear-answer', 'reviewer-failed']) {
    const r = holdRoot(reason);
    const bad = await runReviews(r, { deps: reply('not json') });
    assert.equal(bad[0].result, 'held', reason);
    assert.equal(readLesson(r).review.held, true);
    const good = await runReviews(r, { deps: reply(approve) });
    assert.equal(good[0].result, 'approved', reason);
    assert.equal(readLesson(r).review.verdict, 'approve');
    assert.equal(readLesson(r).review.held, undefined);
    fs.rmSync(r, { recursive: true, force: true });
  }
  const r = holdRoot('attempts');
  const out = await runReviews(r, { deps: reply(approve) });
  assert.equal(out[0].result, 'skipped');
  assert.equal(out[0].reason, 'H1');
  fs.rmSync(r, { recursive: true, force: true });
}

try {
  const all = JSON.parse(capture(() => runDigestList(root, { json: true })));
  assert.equal(all.entries.length, 2);
  const lessons = JSON.parse(capture(() => runDigestList(root, { json: true, kind: 'lesson' })));
  assert.equal(lessons.entries.length, 1);

  const bad = capture(() => runDigestList(root, { kind: 'nope' }));
  assert.equal(bad, '');
  assert.equal(process.exitCode, 1);
  process.exitCode = undefined;

  const dry = [];
  const origLog = console.log;
  console.log = (...a) => dry.push(a.join(' '));
  try { await runReview([], root, { dryRun: true, json: true }); } finally { console.log = origLog; }
  assert.ok(Array.isArray(JSON.parse(dry.join('\n'))));

  await checkRetryHolds();

  const deny = buildDesiredConfig({ command: 'nativ', prefixArgs: [] }).deny;
  assert.ok(deny.includes('Bash(nativ digest undo *)'));
  assert.ok(deny.includes('Bash(nativ digest seen *)'));
  assert.equal(typeof runDigestSeen, 'function');
  console.log('review command tests passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
