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

assert.ok(usageRing({ used: 5, limit: 10 }).includes('>50%<'));
assert.ok(usageRing({ used: 5, limit: 0 }).includes('Usage share not measured yet'));
assert.ok(usageRing({ used: 50, limit: 10 }).includes('>100%<'));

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

// Every class the tile and right-panel renderers emit needs a rule in the assembled stylesheet.
const { renderStudioHtml } = await import('../src/server/studio-ui.ts');
const page = renderStudioHtml();
const css = page.slice(page.indexOf('<style'), page.indexOf('</style>'));
const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]).filter((s) => !s.includes('#panel-'));
const hasRule = (cls) => selectors.some((s) => new RegExp(`\.${cls}(?![\w-])`).test(s));
// Hooks that need no style: state markers and per-kind modifiers.
// feed-ok: kind modifier a page may style; the shared row looks the same for every kind.
const HOOKS = new Set(['feed-ok']);
const emitted = new Set();
const collect = (html) => {
  for (const m of html.matchAll(/class="([^"]*)"/g)) m[1].split(/\s+/).filter(Boolean).forEach((c) => emitted.add(c));
};
const right = (name, p) => { ctx.__arg = p; return run(ctx, `Studio.right.${name}(__arg)`); };

['claude', 'openai', 'gemini'].forEach((provider) => {
  collect(agentRow({ name: 'w', provider, model: 'm', effort: 'low', status: 'busy' }));
});
collect(agentRow(props));
collect(usageRing({ used: 5, limit: 10, label: 'used' }));
collect(statTile({ label: 'a', value: 1, unit: 'x', hint: 'h' }));
collect(statTile({ label: 'a', value: null }));
collect(progressTile({ label: 'm', done: 1, total: 4 }));
collect(feedRow({ title: 't', detail: 'd', time: '1m', kind: 'ok' }));
collect(feedRow({ title: 't' }));
['loading', 'empty', 'error', 'ready'].forEach((state) => {
  collect(tileFrame({ title: 't', state, emptyText: 'None', body: '<i>x</i>', size: 'span2' }));
  collect(tileFrame({ title: 't', state, body: 'b', size: 'row2' }));
  collect(tileFrame({ title: 't', state, body: 'b', size: 'full' }));
});
const card = { id: 'c', kind: 'auth', message: 'm', provider: 'claude', actions: [
  { id: 'a', label: 'Go', recommended: true }, { id: 'b', label: 'No' }] };
for (const hasKey of [true, false]) {
  collect(right('needsYou', { cards: [card], rows: [{ id: 'r', kind: 'k', text: 't' }], hasKey }));
}
const batch = { id: 'b', at: new Date().toISOString(), items: [1, 2] };
for (const hasKey of [true, false]) {
  collect(right('reviewSummary', { lessons: 1, planChanges: 1, batch: null, hasKey, now: Date.now() }));
  collect(right('reviewSummary', { lessons: 0, planChanges: 0, batch, hasKey, now: Date.now() }));
}
for (const status of ['loading', 'error']) {
  collect(right('needsYou', { cards: [], rows: [], hasKey: true, status, error: 'x' }));
}
collect(right('needsYou', { cards: [], rows: [], hasKey: true }));
collect(right('needsYou', { cards: [{ ...card, kind: 'provider_auth' }], rows: [], hasKey: true,
  pending: { 'c:a': true } }));
collect(right('reviewSummary', { lessons: 1, planChanges: 1, held: 1, batch: { pending: true }, hasKey: true, now: 0 }));
const agents = [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }];
const msgs = [
  { id: '1', at: '', from: 'owner', text: 'hi', deliveredAt: '2026-01-01', step: 2 },
  { id: '2', at: '', from: 'owner', text: 'yo', sending: true },
];
for (const hasKey of [true, false]) {
  collect(right('messageAgent', { agents, selected: 'a', messages: msgs, agentStep: 3, hasKey, error: 'oops' }));
  collect(right('messageAgent', { agents, selected: 'b', messages: [], agentStep: 0, hasKey }));
}
assert.ok(emitted.size > 20, 'collected classes from the renderers');
const unstyled = [...emitted].filter((c) => !hasRule(c) && !HOOKS.has(c));
assert.deepEqual(unstyled, [], `classes without a stylesheet rule: ${unstyled.join(', ')}`);
console.log('✔ every class from the tile and right-panel renderers has a rule');
