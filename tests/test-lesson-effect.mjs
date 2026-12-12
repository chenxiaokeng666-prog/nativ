import assert from 'node:assert/strict';
import {
  newEffect, recordDelivery, expireReason,
} from '../src/core/lessons/effect.ts';
import { firstTryRate } from '../src/core/scorecard/fold.ts';
import { learningsDelivered } from '../src/commands/task/task-query.ts';

const DAY = 86400000;
const t0 = '2026-01-01T00:00:00.000Z';
const now0 = Date.parse(t0);

let e = newEffect(0.5, t0);
for (let i = 0; i < 10; i += 1) e = recordDelivery(e, i < 8, t0);
assert.equal(e.deliveries, 10);
assert.equal(e.firstTryWith, 0.8);
assert.equal(expireReason(e, now0 + DAY), null);

let flat = newEffect(0.8, t0);
for (let i = 0; i < 10; i += 1) flat = recordDelivery(flat, i < 8, t0);
assert.equal(expireReason(flat, now0 + DAY), 'no-gain');

let few = newEffect(0.9, t0);
few = recordDelivery(few, false, t0);
assert.equal(expireReason(few, now0 + DAY), null);
assert.equal(expireReason(few, now0 + 61 * DAY), 'stale');
assert.equal(expireReason(newEffect(0.5, t0), now0 + 61 * DAY), 'stale');

assert.equal(firstTryRate([]), null);
assert.equal(firstTryRate([{ firstTry: null }, { firstTry: true }, { firstTry: false }]), 0.5);
assert.deepEqual(learningsDelivered([{ id: 'a' }, { id: 'b' }]), ['a', 'b']);
console.log('lesson effect ok');
