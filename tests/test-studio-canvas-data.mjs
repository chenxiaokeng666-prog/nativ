// Canvas data: Home, Agents and Benchmarks values with realistic lane ids and made-up data.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { appendEvent } from '../dist/core/activity/event-log.js';
import { homeStats } from '../dist/core/scorecard/home-stats.js';
import { costSlices } from '../dist/core/scorecard/fold.js';
import {
  familyOf, lastClosedMilestone, minutesByTask, summarizeBenchmarks,
} from '../dist/core/scorecard/benchmarks.js';
import { handleAgents } from '../dist/server/routes/agents-routes.js';
import { handleBenchmarksSummary } from '../dist/server/routes/scorecard-routes.js';

let failures = 0;
function test(name, fn) {
  try { fn(); console.log(`  ok  ${name}`); } catch (e) { failures++; console.error(`  FAIL ${name}\n${e.stack}`); }
}
console.log('canvas data');

const UUID = '3f2a9c1e-77b0-4d11-8a52-c0ffee000001';
const laneA = { id: `s:${UUID}/a:1a2b3c`, session: UUID, role: 'backend', model: 'claude-sonnet-5-5' };
const laneB = { id: `s:${UUID}/a:4d5e6f`, session: UUID, role: 'backend', model: 'claude-sonnet-5-5' };
const chat = { id: `s:${UUID}/a:9a8b7c`, session: UUID, role: 'architect' };
const model = 'claude-sonnet-5-5';
const tok = { input: 1000, output: 500, cacheRead: 0, cacheCreation: 0 };
const ev = (kind, at, lane, data, task) => ({
  v: 1, at, src: 'hook', lane, kind, data, ...(task ? { task: { id: task, via: 'env' } } : {}),
});
const now = new Date(2026, 5, 10, 15, 0, 0);
const local = (back, h) => new Date(2026, 5, 10 - back, h).toISOString();

function project(milestones, events, telemetry) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-canvas-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: 'm3', milestones };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  if (telemetry) {
    fs.writeFileSync(path.join(dir, '.ai', 'telemetry.json'), JSON.stringify({ tasks: telemetry }));
  }
  for (const e of events) appendEvent(dir, e);
  return dir;
}

const t = (id, status = 'completed') => ({ id, title: id, status, targetFiles: [`src/${id}.ts`] });
// A task done by a lane: the lane holds it, writes its file and the check passes or fails.
function done(id, lane, pass, at) {
  return [
    ev('tool', at, lane, { name: 'Edit', path: `src/${id}.ts`, ok: true }, id),
    ev('verify', at, lane, { pass, durationMs: 5 }, id),
  ];
}
const m1 = { id: 'm1', name: 'one', status: 'completed', tasks: [t('t1'), t('t2'), t('t0', 'dropped')] };
const m2 = { id: 'm2', name: 'two', status: 'in_progress', tasks: [t('t9', 'pending')] };
const m3 = { id: 'm3', name: 'three', status: 'in_progress', tasks: [t('t3'), t('t4'), t('t5')] };

const benchEvents = [
  ...done('t1', laneA, false, '2026-06-01T10:00:00Z'), ...done('t2', laneA, false, '2026-06-01T11:00:00Z'),
  ...done('t9', laneA, true, '2026-06-02T10:00:00Z'),
  ...done('t3', laneA, true, '2026-06-03T10:00:00Z'), ...done('t4', laneB, true, '2026-06-03T11:00:00Z'),
  ...done('t5', laneB, true, '2026-06-03T12:00:00Z'),
];
const telemetry = [
  { taskId: 't3', startedAt: '2026-06-03T09:00:00Z', completedAt: '2026-06-03T09:10:00Z' },
  { taskId: 't4', startedAt: '2026-06-03T09:00:00Z' },
];

test('days: seven, oldest first, null unpriced, 0 empty', () => {
  const unpriced = { ...ev('usage', local(1, 9), laneA, { model: 'made-up', turns: 1, ...tok }), src: 'runner' };
  const priced = ev('agent', local(0, 9), chat, { phase: 'stop', tokens: tok, models: [model] });
  const { days } = homeStats([unpriced, priced], now).spend;
  assert.equal(days.length, 7);
  assert.equal(days[5].usd, null);
  assert.equal(days[0].usd, 0);
  assert.ok(days[6].usd > 0);
  assert.ok(days[0].day < days[6].day);
});

test('step comes from the transcript, null without one', () => {
  const dir = project([m3], []);
  const runs = path.join(dir, '.nativ', 'runs', 'transcripts');
  fs.mkdirSync(runs, { recursive: true });
  const say = (step) => ({ v: 2, seq: step, at: local(0, 8), kind: 'say', step, text: 'x' });
  const lines = [1, 2, 3].map((step) => JSON.stringify(say(step)));
  fs.writeFileSync(path.join(runs, 'r1.jsonl'), lines.join('\n') + '\n');
  const lane = (id, role, runId) => ({
    id, role, runId, status: 'active', model, last: null, task: { id: 't3', title: 'x', via: 'env' },
  });
  const feed = { snapshot: () => ({ lanes: [lane(laneA.id, 'backend', 'r1'), lane(laneB.id, 'verifier', 'r2')] }) };
  const cards = handleAgents(dir, feed).agents;
  assert.equal(cards.find((c) => c.role === 'backend').step, 3);
  assert.equal(cards.find((c) => c.role === 'verifier').step, null);
});

test('minutesByTask uses recorded start and completion only', () => {
  assert.deepEqual(minutesByTask(telemetry), { t3: 10 });
  const dir = project([m1, m2, m3], benchEvents, telemetry);
  const r = handleBenchmarksSummary(dir, new URLSearchParams());
  assert.equal(r.measures.find((m) => m.id === 'minutesToVerified').checked, 1);
});

test('mix counts chat lanes without a run id by the model on the stop event', () => {
  const events = [
    ev('agent', local(0, 8), chat, { phase: 'stop', tokens: tok, models: [model] }),
    ev('tool', local(0, 9), chat, { name: 'Read', ok: true }),
    ev('tool', local(0, 9), { id: 'l-none' }, { name: 'Read', ok: true }),
  ];
  const { mix } = homeStats(events, now);
  assert.deepEqual(mix.providers.map((p) => [p.provider, p.steps]), [['claude', 1]]);
  assert.equal(mix.notRecorded, 1);
});

test('the gate needs this file', () => assert.ok(fs.existsSync(new URL(import.meta.url))));

test('rows are one per model with a family label and no ids', () => {
  const dir = project([m1, m2, m3], benchEvents, telemetry);
  const { rows } = handleBenchmarksSummary(dir, new URLSearchParams());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'claude · claude-sonnet-5-5');
  assert.equal(rows[0].total, 3);
  assert.ok(!/s:|a:[0-9a-f]{6}|[0-9a-f]{8}-/.test(rows[0].label));
});

test('mixed reads several models', () => {
  const score = { taskId: 'a', milestoneId: 'm3', doer: { role: 'backend', model: 'mixed', lane: laneA.id },
    attempts: [], firstTry: true, attemptsToPass: 1, violations: { late: 0 } };
  const r = summarizeBenchmarks({ scores: [score], milestoneId: 'm3', lastMilestoneId: null,
    settings: { minRate: 1, targets: {} }, by: 'model' });
  assert.equal(r.rows[0].key, 'several models');
});

test('cheaper model of the same family is suggested across two lanes', () => {
  const mk = (id, lane, mdl) => ({ taskId: id, milestoneId: 'm3', doer: { role: 'backend', model: mdl, lane },
    attempts: [], firstTry: true, attemptsToPass: 1, violations: { late: 0 } });
  const price = (n) => ({ inputPerM: n, outputPerM: n, cacheWritePerM: 0, cacheReadPerM: 0 });
  const r = summarizeBenchmarks({
    scores: [mk('a', laneA.id, 'claude-opus-5-5'), mk('b', laneB.id, 'claude-haiku-4-5')],
    milestoneId: 'm3', lastMilestoneId: null, settings: { minRate: 1, targets: {} }, by: 'model',
    prices: { 'claude-opus-5-5': price(10), 'claude-haiku-4-5': price(2) },
  });
  assert.equal(r.suggestion.to, 'claude-haiku-4-5');
  assert.equal(familyOf('claude-haiku-4-5'), 'claude');
  assert.equal(familyOf('unlisted-model'), null);
});

test('fewer checked tasks than minRate gives null with counts, last stays', () => {
  const mk = (id, ms, pass) => ({ taskId: id, milestoneId: ms, doer: { role: 'backend', model, lane: laneA.id },
    attempts: [], firstTry: pass, attemptsToPass: 1, violations: { late: 0 } });
  const r = summarizeBenchmarks({
    scores: [mk('a', 'm3', true), mk('o', 'm1', false)], milestoneId: 'm3', lastMilestoneId: 'm1',
    settings: { minRate: 5, targets: { firstTryRate: 0.8 } }, by: 'model',
  });
  const m = r.measures.firstTryRate;
  assert.deepEqual([m.value, m.checked, m.needed, m.verdict], [null, 1, 5, 'Not enough data']);
  assert.equal(m.last, 0);
});

test('last milestone skips an open one and a dropped task does not block', () => {
  const dir = project([m1, m2, m3], benchEvents, telemetry);
  const scores = [{ milestoneId: 'm1', firstTry: false }, { milestoneId: 'm2', firstTry: true }];
  assert.equal(lastClosedMilestone([m1, m2, m3], 'm3', scores), 'm1');
  const r = handleBenchmarksSummary(dir, new URLSearchParams());
  assert.equal(r.measures.find((m) => m.id === 'firstTryRate').last, 0);
});

test('runs count finished runs and chat stops of a role with spend', () => {
  const events = [
    ev('agent', local(0, 8), chat, { phase: 'stop', tokens: tok, models: [model] }),
    { ...ev('run', local(0, 9), { ...laneA, runId: 'r7' }, { runId: 'r7', status: 'completed', engine: 'claude' }),
      src: 'runner' },
  ];
  const dir = project([m3], events);
  const cards = handleAgents(dir, { snapshot: () => ({ lanes: [] }) }).agents;
  const arch = cards.find((c) => c.role === 'architect');
  assert.equal(arch.stats.tasks, 0);
  assert.ok(arch.stats.runs > 0);
  assert.equal(cards.find((c) => c.role === 'backend')?.stats.runs ?? 1, 1);
});

test('weekly spend counts chat agent usage through costSlices', () => {
  const e = ev('agent', local(0, 8), chat, { phase: 'stop', tokens: tok, models: [model] });
  const cost = costSlices([e])[0].costUsd;
  assert.ok(cost > 0);
  assert.equal(homeStats([e], now).spend.weekUsd, cost);
});

if (failures > 0) process.exit(1);
