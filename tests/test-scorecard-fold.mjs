import assert from 'node:assert/strict';
import { foldScorecard } from '../dist/core/scorecard/fold.js';

console.log('--- Scorecard fold ---');

let n = 0;
const at = () => {
  const s = n++;
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  return `2026-01-01T00:${mm}:${String(s % 60).padStart(2, '0')}.000Z`;
};
const ev = (kind, lane, data, extra = {}) => ({ v: 1, at: at(), src: 'hook', lane, kind, data, ...extra });
const W = { id: 'a:w1', agent: 'w1', role: 'worker', model: 'claude-sonnet-5-5', session: 's1' };
const T = { id: 't1', via: 'worktree' };
const task = (id, extra = {}) => ({ id, milestoneId: 'm1', targetFiles: [`src/${id}.ts`], ...extra });
const write = (lane, id) =>
  ev('tool', lane, { name: 'Edit', path: `src/${id}.ts`, ok: true }, { task: { id, via: 'worktree' } });
const verify = (id, d) =>
  ev('verify', { id: 'cli' }, { durationMs: 1, ...d }, { src: 'cli', task: { id, via: 'command' } });
const one = (events, tasks, by = 'role') => foldScorecard(events, tasks, by);
const score = (r, id) => r.tasks.find((t) => t.taskId === id);

// Attempt classes and the flake rule across a reclaim
let r = one([
  write(W, 't1'),
  verify('t1', { pass: false, cause: 'timeout' }),
  verify('t1', { pass: false, filesHash: 'h' }),
  ev('task', { id: 'cli' }, { action: 'reclaim' }, { src: 'cli', task: { id: 't1', via: 'command' } }),
  verify('t1', { pass: true, filesHash: 'h' }),
], [task('t1')]);
assert.deepEqual(score(r, 't1').attempts.map((a) => a.class), ['gate', 'flake', 'pass']);
assert.equal(score(r, 't1').firstTry, true);
assert.equal(score(r, 't1').attemptsToPass, 1);
assert.equal(r.scorecard.groups[0].gate, 1);
assert.equal(r.scorecard.groups[0].flake, 1);

r = one([
  write(W, 't2'),
  verify('t2', { pass: false, filesHash: 'a' }),
  verify('t2', { pass: true, filesHash: 'b' }),
], [task('t2')]);
assert.deepEqual(score(r, 't2').attempts.map((a) => a.class), ['fail', 'pass']);
assert.equal(score(r, 't2').firstTry, false);
assert.equal(score(r, 't2').attemptsToPass, 2);

// --no-verify counts as no check
r = one([write(W, 't3'), verify('t3', { pass: true, skipped: true })], [task('t3')]);
assert.equal(score(r, 't3').firstTry, null);
assert.equal(r.scorecard.groups[0].noCheck, 1);
assert.equal(r.scorecard.groups[0].firstTry.of, 0);

// Doer is the last writer of a target; only non-doer findings count
const P = { id: 'a:pm', role: 'project-manager', session: 's1' };
const cmd = { id: 't4', via: 'command' };
r = one([
  ev('tool', P, { name: 'Edit', path: 'src/t4.ts', ok: true }, { task: cmd }),
  write(W, 't4'),
  verify('t4', { pass: true }),
  ev('finding', W, { id: 'f-1', kind: 'defect', severity: 'high' }, { src: 'cli', task: cmd }),
  ev('finding', P, { id: 'f-2', kind: 'defect', severity: 'low' }, { src: 'cli', task: cmd }),
], [task('t4')]);
assert.equal(score(r, 't4').doer.lane, 'a:w1');
assert.deepEqual(score(r, 't4').findings, { defect: { high: 0, medium: 0, low: 1 } });
assert.equal(r.scorecard.groups[0].findings.low, 1);

// Doer falls back to the holder, then unknown
r = one([ev('tool', W, { name: 'Read', path: 'x', ok: true }, { task: T }), verify('t1', { pass: true })], [task('t1')]);
assert.equal(r.tasks[0].doer.lane, 'a:w1');
r = one([verify('t1', { pass: true })], [task('t1')]);
assert.deepEqual(r.tasks[0].doer, { role: null, model: null, lane: null });
assert.deepEqual(r.scorecard.groups[0].key, { role: 'unknown' });

// Mixed and unknown models
const M = { id: 'a:m', agent: 'm', role: 'worker' };
const stop = { phase: 'stop', tokens: { input: 10, output: 5, cacheRead: 100, cacheCreation: 2 } };
r = one([
  write(M, 't5'),
  ev('agent', M, { ...stop, models: ['claude-sonnet-5-5', 'claude-opus-5-5'] }),
  verify('t5', { pass: true }),
], [task('t5')], 'model');
assert.deepEqual(r.scorecard.groups[0].key, { model: 'mixed' });
assert.equal(r.scorecard.groups[0].tokens.fresh, 17);
assert.equal(r.scorecard.groups[0].costUsd, null);
const U = { id: 'a:u', agent: 'u', role: 'worker' };
r = one([write(U, 't6'), verify('t6', { pass: true })], [task('t6')], 'model');
assert.deepEqual(r.scorecard.groups[0].key, { model: 'unknown model' });

// Usage cost per task and group
const R = { id: 'run:r1', runId: 'r1', role: 'worker', model: 'claude-sonnet-5-5' };
const use = { model: 'claude-sonnet-5-5', turns: 1, input: 1000, output: 500, cacheRead: 9, cacheCreation: 50 };
r = one([
  ev('usage', R, use, { src: 'runner', task: { id: 't7', via: 'env' } }),
  write(R, 't7'),
  verify('t7', { pass: true }),
], [task('t7')]);
assert.equal(score(r, 't7').tokens.fresh, 1550);
assert.ok(score(r, 't7').costUsd > 0);

// Under 20 changed lines gives counts only; 20 or more gives a rate
const shape = { issues: 2, byKind: { 'long-line': 2 } };
r = one([write(W, 't8'), verify('t8', { pass: true, lines: { added: 10, removed: 5 }, shape })], [task('t8')]);
assert.equal(r.scorecard.groups[0].shapePer100Lines, null);
assert.equal(score(r, 't8').shape.issues, 2);
r = one([write(W, 't9'), verify('t9', { pass: true, lines: { added: 40, removed: 10 }, shape })], [task('t9')]);
assert.equal(r.scorecard.groups[0].shapePer100Lines, 4);

// Violations: payload lane, useId join, session main, unattributed, runner, late
const vd = { rule: 'out_of_scope', mode: 'warn', tool: 'Edit', path: 'x' };
const viol = (lane, extra = {}, data = {}) => ev('violation', lane, { ...vd, ...data }, extra);
const S = { id: 's:s9', session: 's9', role: 'main' };
const t10 = { id: 't10', via: 'worktree' };
r = one([
  write(W, 't10'),
  viol(W, { task: t10 }),
  ev('tool', W, { name: 'Edit', path: 'y', ok: true, useId: 'u1' }, { task: t10 }),
  viol(S, {}, { useId: 'u1' }),
  viol(S),
  ev('agent', { id: 'a:x', session: 's8' }, { phase: 'start' }),
  viol({ id: 's:s8', session: 's8' }),
  viol(R, { task: { id: 't10', via: 'env' } }),
  ev('task', { id: 'cli' }, { action: 'complete' }, { src: 'cli', task: { id: 't10', via: 'command' } }),
  viol(W, { task: t10 }, { rule: 'protected_path' }),
], [task('t10')]);
assert.equal(r.scorecard.unattributedViolations, 1);
const w = r.scorecard.groups.find((g) => g.key.role === 'worker');
assert.equal(w.violations.byRule.out_of_scope, 3);
assert.equal(w.violations.byRule.protected_path, 1);
const main = r.scorecard.groups.find((g) => g.key.role === 'main');
assert.equal(main.violations.byRule.out_of_scope, 1);
assert.equal(score(r, 't10').violations.late, 1);
assert.equal(score(r, 't10').violations.protected_path, 1);

// Limit windows: hits per day, tokens in the five hours before resumeAt
const small = { ...use, input: 100, output: 0, cacheRead: 0, cacheCreation: 0 };
r = one([
  ev('usage', R, small, { src: 'runner' }),
  ev('limit', R, { from: 'run', parsed: true, resumeAt: '2026-01-01T04:00:00.000Z' }, { src: 'queue' }),
  ev('limit', R, { from: 'run', parsed: false }, { src: 'queue' }),
], []);
assert.deepEqual(r.scorecard.limits.hitsByDay, [{ day: '2026-01-01', hits: 2 }]);
assert.equal(r.scorecard.limits.tokensBeforeHit.length, 1);
assert.equal(r.scorecard.limits.tokensBeforeHit[0].fresh, 100);

// Decisions and undo counts; researcher appears with cost only
const dec = (action, ref) => ev('decision', { id: 'cli' }, {
  action, kind: 'style', ref, deciderKind: 'agent', deciderRole: 'decider', model: 'claude-haiku-4-5',
}, { src: 'cli' });
const RS = { id: 'a:r', agent: 'r', role: 'researcher', model: 'claude-haiku-4-5' };
const rstop = { phase: 'stop', tokens: { input: 5, output: 5, cacheRead: 0, cacheCreation: 0 } };
r = one([
  dec('decide', 'a'), dec('decide', 'b'), dec('undo', 'a'),
  ev('agent', RS, { ...rstop, models: ['claude-haiku-4-5'] }),
], []);
const d = r.scorecard.groups.find((g) => g.key.role === 'decider');
assert.deepEqual(d.decisions, { made: 2, undone: 1 });
const rg = r.scorecard.groups.find((g) => g.key.role === 'researcher');
assert.equal(rg.tasks, 0);
assert.equal(rg.tokens.fresh, 10);

// Fix links, small numbers, determinism
r = one([write(W, 't11'), verify('t11', { pass: true })], [
  task('t11'),
  task('t12', { fixes: { taskId: 't11', reason: 'gap' } }),
]);
assert.deepEqual(score(r, 't11').fixedBy, [{ taskId: 't12', reason: 'gap' }]);
assert.equal(r.scorecard.groups[0].fewTasks, true);
assert.equal(r.scorecard.groups[0].firstTry.percent, null);
const events = [write(W, 't1'), verify('t1', { pass: true })];
assert.deepEqual(one(events, [task('t1')]), one([...events], [task('t1')]));

// Thresholds passed in change the result
const lo = foldScorecard([write(W, 't1'), verify('t1', { pass: true })], [task('t1')], 'role', undefined,
  { minRate: 1, fewTasks: 1 });
assert.equal(lo.scorecard.groups[0].fewTasks, false);
assert.equal(lo.scorecard.groups[0].firstTry.percent, 100);

console.log('PASS');
