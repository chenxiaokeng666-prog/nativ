import assert from 'node:assert/strict';
import { summarizeBenchmarks } from '../dist/core/scorecard/benchmarks.js';

console.log('--- Benchmarks summary ---');

const score = (id, model, firstTry, over = {}) => ({
  taskId: id, milestoneId: 'm2',
  doer: { role: 'backend', model, lane: model ? `s:3f2a9c1e-77b0-4d11-8a52-c0ffee000001/a:${id}0` : null },
  attempts: [], firstTry, attemptsToPass: firstTry ? 1 : 2,
  violations: { late: 0 }, ...over,
});
const targets = { firstTryRate: 0.8, fixAttempts: 1.5, minutesToVerified: 12, scopeViolations: 0 };
const base = { milestoneId: 'm2', lastMilestoneId: 'm1', settings: { minRate: 2, targets }, by: 'model' };

// Below minRate reads Not enough data
let r = summarizeBenchmarks({ ...base, scores: [score('a', 'claude-opus-5-5', true)] });
assert.equal(r.measures.firstTryRate.verdict, 'Not enough data');
assert.equal(r.measures.firstTryRate.value, null);
assert.equal(r.measures.firstTryRate.checked, 1);
assert.equal(r.measures.firstTryRate.needed, 2);

// Verdicts, last milestone and Not recorded
const scores = [
  score('a', 'claude-opus-5-5', true), score('b', 'claude-opus-5-5', true), score('c', null, false),
  { ...score('z', 'claude-opus-5-5', false), milestoneId: 'm1' },
];
r = summarizeBenchmarks({ ...base, scores });
assert.equal(r.measures.firstTryRate.verdict, 'Worth a look');
assert.equal(r.measures.firstTryRate.last, 0);
assert.equal(r.measures.scopeViolations.verdict, 'On track');
assert.equal(r.rows.at(-1).key, 'Not recorded');
assert.equal(r.rows[0].key, 'claude · claude-opus-5-5');

// No savings without both prices
const price = (n) => ({ inputPerM: n, outputPerM: n, cacheWritePerM: 0, cacheReadPerM: 0 });
const mixed = [
  score('a', 'claude-opus-5-5', true), score('b', 'claude-opus-5-5', true),
  score('c', 'claude-haiku-4-5', true), score('d', 'claude-haiku-4-5', true),
];
r = summarizeBenchmarks({ ...base, scores: mixed, prices: {
  'claude-opus-5-5': price(10), 'claude-haiku-4-5': price(2),
} });
assert.equal(r.suggestion.to, 'claude-haiku-4-5');
assert.equal(r.suggestion.savingsPercent, 80);
r = summarizeBenchmarks({ ...base, scores: mixed, prices: { 'claude-opus-5-5': price(10) } });
assert.equal(r.suggestion, null);
r = summarizeBenchmarks({ ...base, scores: [score('a', 'mixed', true)] });
assert.equal(r.rows[0].key, 'several models');
console.log('ok');
