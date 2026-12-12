import assert from 'node:assert/strict';
import { driftBudget } from '../dist/core/drift-budget.js';

console.log('--- Starting Drift Budget Tests ---');

const task = (id) => ({ id, title: id });
const plan = (ids) => ({ milestones: [{ id: 'm1', tasks: ids.map(task) }] });
const agree = (ids) => ({ milestoneIds: ['m1'], taskIds: { m1: ids } });
const range = (n, p = 't') => Array.from({ length: n }, (_, i) => `${p}${i}`);

// budget from agreed count
assert.equal(driftBudget(plan(range(10)), agree(range(10)), 'm1').budget, 2);
assert.equal(driftBudget(plan(range(11)), agree(range(11)), 'm1').budget, 3);
assert.equal(driftBudget(plan(range(2)), agree(range(2)), 'm1').budget, 1);
assert.equal(driftBudget(plan([]), agree([]), 'm1').budget, 1);

// all additions count
const added = driftBudget(plan([...range(10), 'x1', 'x2']), agree(range(10)), 'm1');
assert.equal(added.used, 2);
assert.equal(added.status, 'ok');

// drops do not refund
const dropped = driftBudget(plan([...range(5), 'x1', 'x2']), agree(range(10)), 'm1');
assert.equal(dropped.used, 2);
assert.equal(dropped.budget, 2);
const droppedOver = driftBudget(plan(['x1', 'x2', 'x3']), agree(range(10)), 'm1');
assert.equal(droppedOver.status, 'needs_re_agreement');

// over budget needs re-agreement
const over = driftBudget(plan([...range(10), 'x1', 'x2', 'x3']), agree(range(10)), 'm1');
assert.equal(over.status, 'needs_re_agreement');
assert.equal(over.used, 3);

// not agreed
assert.equal(driftBudget(plan(range(3)), agree(range(3)), 'm9').status, 'not_agreed');
assert.equal(driftBudget(plan(range(3)), null, 'm1').status, 'not_agreed');

console.log('Drift budget tests passed.');
