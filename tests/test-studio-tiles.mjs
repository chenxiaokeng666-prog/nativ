import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-tiles.mjs`.
console.log('--- Studio shared tile renderers ---');

const ctx = createStudio();
const call = (name, arg) => {
  ctx.__arg = arg;
  return run(ctx, `Studio.tiles.${name}(__arg)`);
};
const agentRow = (p) => call('agentRow', p);
const usageRing = (p) => call('usageRing', p);
const statTile = (p) => call('stat', p);
const formatPrice = (v) => call('formatPrice', v);
const progressTile = (p) => call('progress', p);
const feedRow = (p) => call('feedRow', p);
const tileFrame = (p) => call('frame', p);

const props = { name: 'w', provider: 'claude', model: 'opus', effort: 'high' };
assert.ok(agentRow(props).includes('claude · opus · high'));
assert.ok(!agentRow({ name: 'w', provider: 'a', model: 'b' }).includes('undefined'));
assert.equal(agentRow(props), agentRow(props));
assert.ok(agentRow({ name: '<b>', provider: 'a', model: 'b' }).includes('&lt;b&gt;'));

assert.ok(usageRing({ used: 5, limit: 10 }).includes('50%'));
assert.ok(usageRing({ used: 5, limit: 0 }).includes('0%'));
assert.ok(usageRing({ used: 50, limit: 10 }).includes('100%'));

assert.equal(formatPrice(null), 'price unknown');
assert.equal(formatPrice(undefined), 'price unknown');
assert.equal(formatPrice(0), '$0.00');
const cost = statTile({ label: 'Cost', value: formatPrice(null) });
assert.ok(cost.includes('price unknown'));
assert.ok(!cost.includes('$0'));

assert.ok(progressTile({ label: 'm', done: 1, total: 4 }).includes('width:25%'));
assert.ok(progressTile({ label: 'm', done: 1, total: 0 }).includes('width:0%'));
assert.ok(feedRow({ title: 'Done', time: '1m' }).includes('feed-time'));

assert.ok(tileFrame({ title: 't', state: 'loading' }).includes('skel'));
assert.ok(tileFrame({ title: 't', state: 'empty', emptyText: 'None' }).includes('None'));
assert.ok(tileFrame({ title: 't', state: 'error' }).includes('Retry'));
const ready = tileFrame({ title: 't', state: 'ready', body: '<i>x</i>', size: 'span2' });
assert.ok(ready.includes('tile span2'));
console.log('✔ renderers are pure, escape input, show price unknown, cover all tile states');
