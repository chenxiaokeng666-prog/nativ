import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-charts.mjs`.
console.log('--- Studio shared charts ---');

const ctx = createStudio();
const chart = (name, arg) => {
  ctx.__arg = arg;
  return run(ctx, `Studio.tiles.${name}(__arg)`);
};
const count = (html, re) => (html.match(re) || []).length;
const label = (html) => (html.match(/aria-label="([^"]*)"/) || [])[1];

const spark = chart('sparkline', { values: [1, 3, 2, 5], label: 'x' });
assert.ok(spark.includes('viewBox="0 0 200 48"'));
assert.equal(count(spark, /,/g), 4);
assert.equal(spark, chart('sparkline', { values: [1, 3, 2, 5], label: 'x' }));
assert.ok(chart('sparkline', { values: [4] }).includes('Not enough data'));
assert.ok(!chart('sparkline', { values: [] }).includes('<svg'));
assert.equal(label(chart('sparkline', { values: [1, 3] })), '1, 3');

const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  .map((name, i) => ({ name, value: [3, 4, null, 9, 2, 1, 0][i] }));
const bars = chart('dayBars', { days: week, label: 'w' });
assert.equal(count(bars, /<rect/g), 6);
assert.equal(count(bars, /var\(--run\)/g), 1);
assert.ok(bars.includes('Wed: price unknown'));
assert.ok(bars.includes('Thu highest'));
const none = chart('dayBars', { days: [{ name: 'Mon', value: null }], label: 'w' });
assert.ok(!none.includes('<rect') && !none.includes('highest') && !none.includes('$0'));
assert.equal(label(chart('dayBars', { days: week.slice(0, 3) })), 'Mon 3, Tue 4, Wed price unknown');
assert.ok(chart('dayBars', { days: week.slice(0, 3) }).includes('<rect aria-hidden="true"'));

const seg = chart('segments', { parts: [{ count: 3, kind: 'done', label: 'done' },
  { count: 0, kind: 'run', label: 'running' }, { count: 4, kind: 'wait', label: 'waiting' }] });
assert.equal(count(seg, /class="seg /g), 2);
assert.ok(seg.includes('flex:3') && seg.includes('3 done'));
assert.equal(label(seg), '3 done · 0 running · 4 waiting');

const mix = chart('mixBar', { parts: [{ label: 'a<b', value: 3 }, { label: 'c', value: 1 }] });
assert.ok(mix.includes('75%') && mix.includes('25%') && mix.includes('a&lt;b'));
assert.ok(chart('mixBar', { parts: [{ label: 'a', value: 0 }] }).includes('Not enough data'));
assert.equal(label(mix), 'a&lt;b 75%, c 25%');
const tinted = chart('mixBar', { parts: [{ label: 'a', value: 3, color: 'var(--warn)' },
  { label: 'b', value: 1, color: 'var(--run)' }] });
assert.ok(tinted.includes('background:var(--warn);flex:3'));
assert.ok(tinted.includes('style="color:var(--warn)">●</span>'));
assert.ok(tinted.includes('style="color:var(--run)">●</span>'));
assert.ok(!tinted.includes('mix-1') && !tinted.includes('mix-2'));
assert.ok(mix.includes('>●</span>') && !mix.includes('border-radius'));
assert.ok(mix.includes('mix-seg mix-1') && mix.includes('mix-dot mix-2'));
assert.ok(!/NaN/.test(tinted) && !/NaN/.test(mix));

const pts = [{ label: 'm1', value: 60 }, { label: 'm2', value: 80 }, { label: 'm3', value: 90 }];
const trend = chart('trend', { points: pts, target: 80, label: 't' });
assert.ok(trend.includes('target 80%') && trend.includes('>m1<') && trend.includes('>m3<'));
assert.ok(!chart('trend', { points: pts }).includes('target'));
assert.ok(chart('trend', { points: [pts[0]] }).includes('Not enough data'));
assert.equal(label(chart('trend', { points: pts })), 'm1 60%, m2 80%, m3 90%');

const rows = chart('barRows', { rows: [{ label: 'Opus', value: 5, pct: 50, text: '5 tasks' },
  { label: 'None', value: null, pct: null }] });
assert.ok(rows.includes('width:50%') && rows.includes('width:0%') && rows.includes('5 tasks'));
assert.equal(label(rows), 'Opus 5 tasks, None -');
assert.ok(chart('barRows', { rows: [] }).includes('Not enough data'));

// Edge values never produce NaN, undefined or Infinity.
const big = 1e15;
const outputs = [
  ...[[], [0], [0, 0], [5, 5, 5], [0, big], [null, 1, NaN, 2]].map((values) => chart('sparkline', { values })),
  ...[[0, 0], [big, 1], [null, null], [7]].map((v) => chart('dayBars', { days: v.map((value) => ({ name: 'd', value })) })),
  ...[[0, 0], [big, 1], [NaN, 1]].map((v) => chart('segments', { parts: v.map((count) => ({ count, kind: 'done', label: 'x' })) })),
  ...[[0, 0], [big, 1], [NaN, 1]].map((v) => chart('mixBar', { parts: v.map((value) => ({ label: 'x', value })) })),
  ...[[0, 0], [50, 50], [big, -big], [null, 1]].map((v) => chart('trend', { points: v.map((value) => ({ label: 'm', value })) })),
  ...[[0, 0], [big, 1], [null, NaN]].map((v) => chart('barRows', { rows: v.map((pct) => ({ label: 'r', value: pct, pct })) })),
];
outputs.forEach((html) => assert.ok(!/NaN|undefined|Infinity/.test(html), html));
const zeroBars = chart('dayBars', { days: [{ name: 'a', value: 0 }, { name: 'b', value: 0 }] });
assert.ok(!zeroBars.includes('<rect'));
const equal = chart('dayBars', { days: [{ name: 'a', value: 2 }, { name: 'b', value: 2 }] });
assert.equal(count(equal, /<rect/g), 2);
assert.equal(chart('sparkline', { values: [5, 5, 5] }).match(/points="([^"]*)"/)[1], '0,24 100,24 200,24');
console.log('✔ charts are pure, draw no bar for unknown spend, never show NaN, label their values');
