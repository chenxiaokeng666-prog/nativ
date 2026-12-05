import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-controls.mjs`.
console.log('--- Studio shared controls ---');

const ctx = createStudio();
const ui = (name, ...args) => {
  ctx.__args = args;
  return run(ctx, `Studio.ui.${name}.apply(null, __args)`);
};

const head = ui('pageHeader', { context: 'C', title: '<T>', sub: 'S', actions: ['<i>a</i>', '<i>b</i>'] });
assert.ok(head.includes('<h1 class="ui-head-title">&lt;T&gt;</h1>'));
assert.ok(head.includes('ui-head-context') && head.includes('ui-head-sub'));
assert.ok(head.includes('<i>a</i><i>b</i>'));
const bare = ui('pageHeader', { title: 'T' });
assert.ok(!bare.includes('ui-head-context') && !bare.includes('ui-head-sub') && !bare.includes('ui-head-actions'));

const big = ui('button', { text: '<x>', variant: 'primary', size: 'lg', icon: '<svg></svg>' });
assert.ok(big.includes('ui-btn-primary') && big.includes('ui-btn-lg') && big.includes('&lt;x&gt;'));
const small = ui('button', { text: 'x', disabled: true, label: 'L' });
assert.ok(small.includes('ui-btn-outline') && small.includes('ui-btn-sm'));
assert.ok(small.includes(' disabled') && small.includes('aria-label="L"'));

const items = [{ id: 'a', label: 'All', count: 3 }, { id: 'b', label: '<b>' }];
const pills = ui('pills', items, 'a');
assert.ok(pills.includes('data-pill="a" aria-pressed="true">All 3'));
assert.ok(pills.includes('data-pill="b" aria-pressed="false">&lt;b&gt;'));
const seg = ui('segmented', items, 'b', 'View');
assert.ok(seg.includes('aria-label="View"') && seg.includes('data-seg="b" aria-pressed="true"'));
assert.ok(seg.includes('data-seg="a" aria-pressed="false"'));

const dot = ui('stateDot', 'ok', 'Done <1>');
assert.ok(dot.includes('state-dot state-dot-ok') && dot.includes('Done &lt;1&gt;'));
assert.ok(!/class="state"|class="state /.test(dot) && !/ state[ "]/.test(dot.replace(/state-dot\S*/g, '')));
assert.ok(ui('stateDot', 'nope', 'w').includes('state-dot-idle'));

const fold = ui('fold', { title: 'T', body: '<p>b</p>', open: true });
assert.ok(fold.startsWith('<details class="ui-fold" open><summary class="ui-fold-summary">T</summary>'));
assert.ok(!ui('fold', { title: 'T', body: '' }).includes(' open'));

assert.ok(ui('statRow', [{ label: 'a', value: 1 }]).includes('class="ui-stats"'));
console.log('✔ shared controls render escaped markup');
