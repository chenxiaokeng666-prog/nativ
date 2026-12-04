import assert from 'node:assert/strict';
import { summarizeBenchmarks } from '../dist/core/scorecard/benchmarks.js';

console.log('--- Benchmarks summary ---');

const score = (id, model, firstTry, over = {}) => ({
  taskId: id, milestoneId: 'm2',
  doer: { role: 'backend', model, lane: model ? 'claude' : null },
  attempts: [], firstTry, attemptsToPass: firstTry ? 1 : 2,
  violations: { late: 0 }, ...over,
});
const targets = { firstTryRate: 0.8, fixAttempts: 1.5, minutesToVerified: 12, scopeViolations: 0 };
const base = { milestoneId: 'm2', lastMilestoneId: 'm1', settings: { minRate: 2, targets }, by: 'model' };

// Below minRate reads Not enough data
let r = summarizeBenchmarks({ ...base, scores: [score('a', 'big', true)] });
assert.equal(r.measures.firstTryRate.verdict, 'Not enough data');

// Verdicts, last milestone and Not recorded
const scores = [
  score('a', 'big', true), score('b', 'big', true), score('c', null, false),
  { ...score('z', 'big', false), milestoneId: 'm1' },
];
r = summarizeBenchmarks({ ...base, scores });
assert.equal(r.measures.firstTryRate.verdict, 'Worth a look');
assert.equal(r.measures.firstTryRate.last, 0);
assert.equal(r.measures.scopeViolations.verdict, 'On track');
assert.equal(r.rows.at(-1).key, 'Not recorded');
assert.equal(r.rows[0].key, 'claude · big');

// No savings without both prices
const price = (n) => ({ inputPerM: n, outputPerM: n, cacheWritePerM: 0, cacheReadPerM: 0 });
const mixed = [
  score('a', 'big', true), score('b', 'big', true),
  score('c', 'small', true), score('d', 'small', true),
];
r = summarizeBenchmarks({ ...base, scores: mixed, prices: { big: price(10), small: price(2) } });
assert.equal(r.suggestion.to, 'small');
assert.equal(r.suggestion.savingsPercent, 80);
r = summarizeBenchmarks({ ...base, scores: mixed, prices: { big: price(10) } });
assert.equal(r.suggestion, null);
console.log('ok');
