import assert from 'node:assert/strict';
import { suggestModels, formatSuggestions } from '../src/core/models-suggest.ts';

const make = (model, n, passed, cost) => Array.from({ length: n }, (_, i) => ({
  role: 'backend', model, kind: 'unit', firstTry: i < passed, costUsd: cost,
}));

// cheapest model above the threshold wins
const rows = suggestModels([
  ...make('big', 10, 10, 2), ...make('small', 10, 9, 0.5), ...make('weak', 10, 3, 0.1),
]);
assert.equal(rows.length, 1);
assert.equal(rows[0].suggestion.model, 'small');

// below the sample floor: no guess
const few = suggestModels(make('small', 4, 4, 0.5));
assert.equal(few[0].suggestion, null);
assert.equal(few[0].note, 'not enough data');

// filters
assert.equal(suggestModels(make('small', 5, 5, 1), { role: 'frontend' }).length, 0);
assert.equal(suggestModels(make('small', 5, 5, 1), { kind: 'docs' }).length, 0);

assert.match(formatSuggestions(rows), /advice only; routing is not a guardrail/);
console.log('models-suggest ok');
