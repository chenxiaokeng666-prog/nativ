// PM score: approval rate, speed, sameness, outcomes, scorecard --pm and the digest section.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pmScore, reviewShare, renderPmSection } from '../dist/core/scorecard/pm-score.js';
import { appendDigest } from '../dist/core/review-digest.js';
import { pmDigestSection } from '../dist/core/review-digest.js';
import { pmScorecardText } from '../dist/commands/scorecard.js';

const d = (over = {}) => ({ kind: 'lesson', approved: true, readSeconds: 30, reason: 'r', ...over });
const many = (n, over) => Array.from({ length: n }, (_, i) => d({ reason: `r${i}`, ...over }));

// approval rate and flag
const high = pmScore(many(20));
assert.equal(high.approvalRate, 1);
assert.equal(high.flagged, true);
assert.equal(high.reviewNext, 10);
const mixed = pmScore([...many(10), ...many(10, { approved: false })]);
assert.equal(mixed.approvalRate, 0.5);
assert.equal(mixed.flagged, false);
assert.equal(mixed.reviewNext, 0);
console.log('ok approval rate and flag');

// too fast flagged
const fast = pmScore([
  d({ kind: 'lesson', readSeconds: 4 }), d({ kind: 'answer', readSeconds: 4 }),
  d({ kind: 'plan_change', readSeconds: 9 }), d({ kind: 'settle', readSeconds: 9 }),
  d({ kind: 'lesson', readSeconds: 5, reason: 'a' }), d({ kind: 'plan_change', readSeconds: 10, reason: 'b' }),
]);
assert.equal(fast.tooFast, 4);
assert.equal(fast.speed.lesson.count, 2);
console.log('ok too fast flagged');

// same reason flagged
const same = pmScore([d({ reason: ' Fits ' }), d({ reason: 'fits' }), d({ reason: 'other' })]);
assert.equal(same.sameReasons, 1);
console.log('ok same reason flagged');

// outcome score
const out = pmScore([
  d({ milestone: 'm1', undone: true }), d({ milestone: 'm1', firstAttemptFailed: true, reason: 'x' }),
  d({ milestone: 'm2', finding: true, reason: 'y' }), d({ milestone: 'm3', reason: 'z' }),
]);
const byM = Object.fromEntries(out.outcomes.map((o) => [o.milestone, o.score]));
assert.ok(byM.m3 > byM.m2 && byM.m2 > byM.m1);
assert.equal(byM.m3, 100);
console.log('ok outcome score');

// a falling score only routes more decisions to review
let prev = reviewShare(100, 0);
for (let s = 90; s >= 0; s -= 10) {
  const now = reviewShare(s, 0);
  assert.ok(now >= prev, 'lower score never reviews fewer');
  prev = now;
}
assert.ok(reviewShare(0, 10) >= 10, 'never below the rate flag');
console.log('ok score never widens');

// scorecard output and digest section
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-pmscore-'));
fs.mkdirSync(path.join(root, '.ai'));
const pm = { kind: 'agent', role: 'pm', provider: 'p', model: 'm' };
try {
  for (let i = 0; i < 4; i += 1) {
    appendDigest(root, { kind: 'lesson', ref: `l-${i}`, summary: `Lesson ${i}`, decision: 'approved', decider: pm });
  }
  appendDigest(root, { kind: 'lesson', ref: 'l-p', summary: 'Person', decision: 'approved',
    decider: { kind: 'person', via: 'cli' } });
  const text = pmScorecardText(root);
  assert.match(text, /PM/);
  assert.match(text, /Approval rate/);
  const section = pmDigestSection(root);
  assert.match(section, /Approval rate/);
  assert.match(section, /Flags/);
  assert.match(section, /Score/);
  assert.equal(section.split('\n').filter((l) => l.startsWith('  - ')).length, 3);
  assert.ok(renderPmSection(pmScore([])).includes('Approval rate'));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('ok scorecard output and digest section');
