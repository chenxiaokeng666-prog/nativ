import assert from 'node:assert';
import { THRESHOLD, confidenceOf, overThreshold } from '../src/core/lessons/candidates.ts';

const DAY = 86400000;
const now = Date.parse('2026-12-01T00:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

function cand(kind, tasks, ageDays = 1, area = 'src/a') {
  return {
    id: `lc-${kind}-${tasks.join('')}`, fingerprint: `${kind}-${tasks.join('')}`, kind, area,
    role: 'backend', codes: [], confidence: 0, firstAt: iso(now), lastAt: iso(now), status: 'open',
    evidence: tasks.map((t, i) => ({ taskId: t, eventId: `e${i}`, at: iso(now - ageDays * DAY) })),
  };
}

assert.strictEqual(THRESHOLD, 0.5);
assert.strictEqual(confidenceOf(cand('verify', ['t1']), now, {}), 0.2);
assert.strictEqual(confidenceOf(cand('verify', ['t1', 't2']), now, {}), 0.5);
assert.strictEqual(confidenceOf(cand('verify', ['t1', 't2', 't3']), now, {}), 0.8);
assert.strictEqual(confidenceOf(cand('verify', ['t1', 't1']), now, {}), 0.2);
assert.strictEqual(confidenceOf(cand('verify', ['t1', 't2'], 40), now, {}), 0);

const bonus = confidenceOf(cand('verify', ['t1', 't2']), now, { answerAreas: ['src/a'] });
assert.ok(Math.abs(bonus - 0.6) < 1e-9);
const esc = cand('escalate:schema_flaw', ['t9']);
const all = [cand('verify', ['t1', 't2']), esc];
const withEsc = confidenceOf(all[0], now, { others: all });
assert.ok(Math.abs(withEsc - 0.6) < 1e-9);
assert.strictEqual(confidenceOf(cand('verify', ['t1', 't2', 't3']), now, { answerAreas: ['src/a'] }), 0.9);

const strong = cand('verify', ['t1', 't2']);
strong.confidence = 0.5;
const weak = cand('verify', ['t3']);
weak.confidence = 0.2;
const listed = overThreshold({ candidates: [strong, weak], rejected: {} });
assert.deepStrictEqual(listed.map((c) => c.id), [strong.id]);
console.log('lesson confidence ok');
