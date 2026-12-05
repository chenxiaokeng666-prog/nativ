import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-charts.mjs`.
console.log('--- Studio shared charts ---');

const ctx = createStudio();
const chart = (name, arg) => {
  ctx.__arg = arg;
  return run(ctx, `Studio.charts.${name}(__arg)`);
};
const count = (html, re) => (html.match(re) || []).length;

const spark = chart('sparkline', { values: [1, 3, 2, 5], label: 'x' });
assert.ok(spark.includes('viewBox="0 0 200 48"'));
assert.equal(count(spark, /,/g), 4);
assert.equal(spark, chart('sparkline', { values: [1, 3, 2, 5], label: 'x' }));
assert.ok(chart('sparkline', { values: [4] }).includes('Not enough data'));
assert.ok(!chart('sparkline', { values: [] }).includes('<svg'));

const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  .map((name, i) => ({ name, value: [3, 4, null, 9, 2, 1, 0][i] }));
const bars = chart('dayBars', { days: week, label: 'w' });
assert.equal(count(bars, /<rect/g), 6);
assert.equal(count(bars, /var\(--run\)/g), 1);
assert.ok(bars.includes('Wed: price unknown'));
assert.ok(bars.includes('Thu highest'));
const none = chart('dayBars', { days: [{ name: 'Mon', value: null }], label: 'w' });
assert.ok(!none.includes('<rect') && !none.includes('highest') && !none.includes('$0'));

const seg = chart('segments', { parts: [{ count: 3, kind: 'done', label: 'done' },
  { count: 0, kind: 'run', label: 'running' }, { count: 4, kind: 'wait', label: 'waiting' }] });
assert.equal(count(seg, /class="seg /g), 2);
assert.ok(seg.includes('flex:3') && seg.includes('3 done'));

const mix = chart('stackedMix', { parts: [{ label: 'a<b', value: 3 }, { label: 'c', value: 1 }] });
assert.ok(mix.includes('75%') && mix.includes('25%') && mix.includes('a&lt;b'));
assert.ok(chart('stackedMix', { parts: [{ label: 'a', value: 0 }] }).includes('Not enough data'));

const pts = [{ label: 'm1', value: 60 }, { label: 'm2', value: 80 }, { label: 'm3', value: 90 }];
const trend = chart('trendLine', { points: pts, target: 80, label: 't' });
assert.ok(trend.includes('target 80%') && trend.includes('>m1<') && trend.includes('>m3<'));
assert.ok(!chart('trendLine', { points: pts }).includes('target'));
assert.ok(chart('trendLine', { points: [pts[0]] }).includes('Not enough data'));
console.log('✔ charts are pure, draw no bar for unknown spend, say Not enough data on thin history');
