import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel, NOW } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';

// Run with `npx tsx tests/test-studio-feed-time.mjs`: the Just happened feed reads activity events.
const api = {
  milestones: [{ id: 'm1', name: 'One', tasks: [
    { id: 'task-1', title: 'Done thing', status: 'completed', assignedSubagent: 'backend', dependencies: [] },
  ] }],
  telemetry: { taskBreakdowns: [] }, runs: [], status: { styleDecisions: [] }, escalations: [], logTail: {},
};
const at = (mins) => new Date(NOW - mins * 60_000).toISOString();
const ev = (kind, mins, data, task) => ({ v: 1, at: at(mins), src: 'runner', lane: { kind: 'agent', id: 'a' },
  kind, data, ...(task ? { task: { id: task, via: 'worktree' } } : {}) });
const hhmm = (mins) => new Date(NOW - mins * 60_000)
  .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

async function feed(events) {
  const ctx = createStudio();
  ctx.pipe = { session: { human: false }, planChanges: [], lessons: [], queue: null,
    activity: { lanes: [], events, cursor: null, truncated: false } };
  ctx.api = () => Promise.resolve({});
  loadModel(ctx, api);
  vm.runInContext(wrapPage(homePage.script), ctx);
  ctx.Studio.repaint = () => {};
  const def = ctx.Studio.pages.home;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  const html = def.render({ model: ctx.Studio.model, state: ctx.Studio.state });
  return { html, ctx, rows: html.slice(html.indexOf('data-tile="feed"')) };
}

const none = await feed([]);
assert.match(none.rows, /Nothing has happened yet\./, 'empty feed says so');

const events = [
  ev('verify', 10, { pass: true, durationMs: 1 }, 'task-239'),
  ev('verify', 20, { pass: false, durationMs: 1 }, 'task-240'),
  ev('verify', 25, { pass: false, durationMs: 1, cause: 'timeout' }, 'task-241'),
  ev('verify', 5, { pass: true, durationMs: 0, skipped: true }, 'task-300'),
  ev('decision', 30, { action: 'decide', kind: 'escalation', ref: 'esc-12', verdict: 'approve',
    deciderKind: 'human' }),
  ev('task', 40, { action: 'block' }, 'task-242'),
  ev('tool', 1, { name: 'Edit' }),
];
const { html, rows } = await feed(events);
const texts = [...rows.matchAll(/class="feed-title">([^<]*)</g)].map((m) => m[1]);
assert.deepEqual(texts, ['task-239 passed its check', 'task-240 check failed', 'task-241 check timed out',
  'Escalation approved: esc-12'], 'newest four sentences, newest first');
assert.equal((rows.match(/class="feed-row/g) || []).length, 4, 'four rows at most');
assert.ok(!rows.includes('task-300'), 'a skipped check has no row');
assert.ok(!rows.includes('task-242') && !rows.includes('Edit'), 'older and other kinds are not shown');
assert.match(rows, /feed-row feed-ok/);
assert.match(rows, /feed-row feed-warn/);
const times = [...rows.matchAll(/class="feed-time">([^<]*)</g)].map((m) => m[1]);
assert.deepEqual(times, [hhmm(10), hhmm(20), hhmm(25), hhmm(30)], 'times are 24 hour HH:MM');
assert.ok(times.every((t) => /^\d\d:\d\d$/.test(t)));
assert.ok(!html.includes('&lt;time'), 'time markup is not escaped');

const more = await feed([ev('task', 5, { action: 'block' }, 'task-9'), ev('task', 6, { action: 'escalate' }, 'task-8'),
  ev('decision', 7, { action: 'hold', kind: 'lesson', ref: 'l-1', deciderKind: 'rule' }),
  ev('decision', 8, { action: 'decide', kind: 'plan-change', ref: 'pc-1', verdict: 'reject', deciderKind: 'human' })]);
assert.match(more.rows, /task-9 is blocked/);
assert.match(more.rows, /task-8 was escalated/);
assert.match(more.rows, /Lesson held for you: l-1/);
assert.match(more.rows, /Plan change rejected: pc-1/);
assert.match(more.rows, /feed-row feed-bad/);

assert.equal(none.ctx.Studio.resolveHash('#pods', ['home', 'agents']), 'agents');
console.log('Feed sentences, cap, time and #pods redirect OK');
