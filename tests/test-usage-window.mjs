// usageWindow: not measured without a hit, share against the largest observed window.
import assert from 'node:assert/strict';
import { usageWindow } from '../dist/core/scorecard/usage-window.js';

const now = new Date('2026-06-01T12:00:00Z');
const lane = { id: 'l1', kind: 'runner', label: 'l1' };
const usage = (at, input) => ({ v: 1, at, src: 'runner', lane, kind: 'usage',
  data: { model: 'sonnet', turns: 1, input, output: 0, cacheRead: 0, cacheCreation: 0 } });
const limit = (at, resumeAt) => ({ v: 1, at, src: 'runner', lane, kind: 'limit',
  data: { from: 'run', resumeAt, parsed: true } });

let failures = 0;
function test(name, fn) {
  try { fn(); console.log(`  ok  ${name}`); } catch (e) { failures++; console.error(`  FAIL ${name}\n${e.stack}`); }
}
console.log('usage window');

test('no hit is not measured with a null share', () => {
  const u = usageWindow([usage('2026-06-01T11:00:00Z', 100)], now);
  assert.equal(u.basis, 'not-measured');
  assert.equal(u.share, null);
  assert.equal(u.freshTokens, 100);
  assert.equal(u.windowStart, '2026-06-01T07:00:00.000Z');
});

test('one hit gives the observed limit and a share', () => {
  const events = [usage('2026-06-01T01:00:00Z', 1000),
    limit('2026-06-01T02:00:00Z', '2026-06-01T06:00:00Z'),
    usage('2026-06-01T07:00:00Z', 250)];
  const u = usageWindow(events, now);
  assert.equal(u.basis, 'observed');
  assert.equal(u.observedLimit, 1000);
  assert.equal(u.freshTokens, 250);
  assert.equal(u.share, 0.25);
  assert.equal(u.windowStart, '2026-06-01T06:00:00.000Z');
  assert.equal(u.lastHitAt, '2026-06-01T02:00:00Z');
});

test('several hits use the largest window and cap at 1', () => {
  const events = [usage('2026-06-01T00:00:00Z', 500),
    limit('2026-06-01T01:00:00Z', '2026-06-01T05:00:00Z'),
    usage('2026-06-01T05:30:00Z', 300),
    limit('2026-06-01T06:00:00Z', '2026-06-01T09:00:00Z'),
    usage('2026-06-01T10:00:00Z', 900)];
  const u = usageWindow(events, now);
  assert.equal(u.observedLimit, 500);
  assert.equal(u.freshTokens, 900);
  assert.equal(u.share, 1);
});

if (failures) process.exit(1);
