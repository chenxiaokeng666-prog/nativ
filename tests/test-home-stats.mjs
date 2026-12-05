// homeStats: 7-day spend, today's provider mix, and usage resetsAt.
import assert from 'node:assert/strict';
import { homeStats } from '../dist/core/scorecard/home-stats.js';
import { usageWindow } from '../dist/core/scorecard/usage-window.js';

const now = new Date(2026, 5, 10, 15, 0, 0);
const at = (daysBack, h = 10) => new Date(2026, 5, 10 - daysBack, h).toISOString();
const lane = (runId) => ({ id: 'l1', kind: 'runner', label: 'l1', runId });
const usage = (when, costUsd) => ({ v: 1, at: when, src: 'runner', lane: lane(), kind: 'usage',
  data: { model: 'm', turns: 1, input: 1, output: 0, cacheRead: 0, cacheCreation: 0, costUsd } });
const run = (runId, engine) => ({ v: 1, at: at(0, 1), src: 'runner', lane: lane(runId), kind: 'run',
  data: { runId, status: 'started', engine } });
const tool = (runId) => ({ v: 1, at: at(0, 9), src: 'hook', lane: lane(runId), kind: 'tool',
  data: { name: 'Read', ok: true } });

let failures = 0;
function test(name, fn) {
  try { fn(); console.log(`  ok  ${name}`); } catch (e) { failures++; console.error(`  FAIL ${name}\n${e.stack}`); }
}
console.log('home stats');

test('empty log has null spend and an empty mix', () => {
  const s = homeStats([], now);
  assert.equal(s.spend.weekUsd, null);
  assert.equal(s.spend.highestDay, null);
  assert.deepEqual(s.mix.providers, []);
  assert.equal(s.mix.notRecorded, 0);
});

test('spend sums only the last 7 days and names the highest day', () => {
  const s = homeStats([usage(at(0), 1), usage(at(2), 3), usage(at(8), 50), usage(at(1), undefined)], now);
  assert.equal(s.spend.weekUsd, 4);
  assert.equal(s.spend.highestDay.usd, 3);
  assert.equal(s.spend.unpricedEvents, 1);
});

test('unpriced events alone give null, not 0', () => {
  assert.equal(homeStats([usage(at(0), undefined)], now).spend.weekUsd, null);
});

test('mix shares add to 1 and unknown runs go to notRecorded', () => {
  const events = [run('a', 'claude'), run('b', 'gemini'),
    tool('a'), tool('a'), tool('a'), tool('b'), tool('zzz'), tool(undefined)];
  const { mix } = homeStats(events, now);
  assert.deepEqual(mix.providers.map((p) => [p.provider, p.steps]), [['claude', 3], ['gemini', 1]]);
  assert.equal(mix.providers.reduce((a, p) => a + p.share, 0), 1);
  assert.equal(mix.notRecorded, 2);
});

test('spend days are seven, oldest first, null when unpriced and 0 when empty', () => {
  const s = homeStats([usage(at(0), 2), usage(at(1), undefined)], now);
  assert.equal(s.spend.days.length, 7);
  assert.equal(s.spend.days[6].usd, 2);
  assert.equal(s.spend.days[5].usd, null);
  assert.equal(s.spend.days[0].usd, 0);
  assert.ok(s.spend.days[0].day < s.spend.days[6].day);
});

test('resetsAt is null when not measured', () => {
  const u = usageWindow([], now);
  assert.equal(u.basis, 'not-measured');
  assert.equal(u.resetsAt, null);
});

test('resetsAt is five hours after the window start when observed', () => {
  const events = [usage('2026-06-01T01:00:00Z', 1),
    { v: 1, at: '2026-06-01T02:00:00Z', src: 'runner', lane: lane(), kind: 'limit',
      data: { from: 'run', resumeAt: '2026-06-01T06:00:00Z', parsed: true } }];
  const u = usageWindow(events, new Date('2026-06-01T12:00:00Z'));
  assert.equal(u.basis, 'observed');
  assert.equal(u.resetsAt, '2026-06-01T11:00:00.000Z');
});

if (failures > 0) process.exit(1);
