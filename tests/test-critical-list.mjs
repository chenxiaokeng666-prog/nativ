import assert from 'node:assert/strict';
import { CRITICAL_ITEMS, requireCriticalItem } from '../dist/modules/state/index.js';

assert.equal(CRITICAL_ITEMS.length, 9, 'nine items in order');
assert.match(CRITICAL_ITEMS[0], /agreed goals/);
assert.match(CRITICAL_ITEMS[5], /release/);
assert.match(CRITICAL_ITEMS[8], /risk: high/);

assert.equal(requireCriticalItem(6), CRITICAL_ITEMS[5]);
for (const bad of [undefined, null, 0, 10, 1.5, '3', NaN]) {
  assert.throws(() => requireCriticalItem(bad), /critical item/, `card without item refused: ${bad}`);
}

assert.ok(Object.isFrozen(CRITICAL_ITEMS), 'frozen');
assert.throws(() => CRITICAL_ITEMS.push('x'));
assert.throws(() => { CRITICAL_ITEMS[0] = 'x'; });
console.log('critical-list ok');
