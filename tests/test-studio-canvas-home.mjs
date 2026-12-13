import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel, NOW } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';

// Run with `npx tsx tests/test-studio-canvas-home.mjs`.
console.log('--- Studio Home equals the canvas (Bento-Home) ---');

const task = (id, status) => ({ id, title: 't ' + id, status, assignedSubagent: 'backend', dependencies: [] });
const plan = () => ({
  milestones: [
    { id: 'm1', name: 'Done one', tasks: [task('task-1', 'completed'), task('task-2', 'dropped')] },
    { id: 'm2', name: 'Active two', tasks: [task('task-3', 'completed'), task('task-4', 'in_progress'),
      task('task-5', 'pending'), task('task-6', 'pending')] },
  ],
  telemetry: { taskBreakdowns: [] }, runs: [], status: { styleDecisions: [] }, escalations: [], logTail: {},
});
const agent = (extra) => ({ key: 'k', role: 'worker', taskId: 'task-4', provider: 'claude-cli',
  model: 'claude-sonnet-5-5', effort: 'medium', state: 'working', step: 7, doing: 'Writing',
  stats: { tasks: 1, firstTryRate: null, costUsd: null }, ...extra });
const measure = (value, last, extra) => ({ id: 'firstTryRate', value, last, checked: 3, needed: 5, ...extra });
const route = (over) => ({
  '/api/pipeline/studio/home': { ok: true, tiles: ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed'] },
  '/api/pipeline/agents': { ok: true, agents: [agent()] },
  '/api/pipeline/benchmarks/summary': { ok: true, measures: [measure(0.6666666666666666, 0.56)],
    trend: [{ milestoneId: 'm1', rate: 0.5 }, { milestoneId: 'm2', rate: 0.67 }] },
  '/api/pipeline/usage': { ok: true, usage: { share: 0.62 }, resetsAt: new Date(NOW + 130 * 60_000).toISOString() },
  '/api/pipeline/studio/home/stats': { ok: true,
    spend: { weekUsd: 5.1, highestDay: { day: '2026-12-03', usd: 2 },
      days: [{ day: '2026-12-02', usd: 1 }, { day: '2026-12-03', usd: 2 }] },
    mix: { providers: [{ provider: 'claude', steps: 58, share: 0.58 }, { provider: 'openai', steps: 27, share: 0.27 },
      { provider: 'gemini', steps: 15, share: 0.15 }] } },
  ...over,
});
const at = (m) => new Date(NOW - m * 60_000).toISOString();
const ev = (kind, m, data, id) => ({ v: 1, at: at(m), src: 'runner', lane: { kind: 'agent', id: 'a' }, kind, data,
  ...(id ? { task: { id, via: 'worktree' } } : {}) });

async function home(routes, events = []) {
  const ctx = createStudio();
  ctx.pipe = { session: { human: true }, planChanges: [], lessons: [], queue: null,
    activity: { lanes: [], events, cursor: null, truncated: false } };
  ctx.api = (p) => Promise.resolve(routes[p]);
  loadModel(ctx, plan());
  vm.runInContext(wrapPage(homePage.script), ctx);
  ctx.Studio.repaint = () => {};
  const def = ctx.Studio.pages.home;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return def.render({ model: ctx.Studio.model, state: ctx.Studio.state });
}
const tile = (html, id) => {
  const start = html.indexOf(`data-tile="${id}"`);
  assert.ok(start >= 0, `tile ${id}`);
  return html.slice(start, html.indexOf('</section>', start));
};
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

const html = await home(route());

// Header: context line above the title, the active milestone is the later one
assert.match(html, /class="ui-head-context">Milestone m2 · Active two · 1 of 4 tasks done</);
assert.ok(html.indexOf('ui-head-context') < html.indexOf('ui-head-title'));
assert.match(tile(html, 'milestone'), /data-fact="milestone">25%</);
assert.match(tile(html, 'milestone'), /1 done · 1 running · 2 waiting/);
console.log('ok header and milestone');

// Tiles in canvas order, one title each, no card inside a tile
const ids = [...html.matchAll(/data-tile="(\w+)"/g)].map((m) => m[1]);
assert.deepEqual(ids, ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed']);
for (const id of ids) {
  const t = tile(html, id);
  assert.equal((t.match(/<h3>/g) || []).length, 1, id + ' title once');
  assert.equal((t.match(/class="tile[ "]/g) || []).length, 1, id + ' holds no nested card');
  const title = text(t.match(/<h3>(.*?)<\/h3>/)[1]);
  assert.equal(text(t.slice(t.indexOf('</h3>'))).split(title).length - 1, 0, id + ' body does not repeat title');
}
assert.match(html, /tile span2 row2/);
assert.match(html, /data-tile="mix" class="tile span2"/);
console.log('ok tile order and titles');

// First try: untidy rate reads whole percent with its change; null reads Not enough data
const first = tile(html, 'first');
assert.match(first, /data-fact="first-try">67%</);
assert.match(first, /Up from 56% last milestone/);
assert.doesNotMatch(first, /0\.666/);
assert.match(first, /chart-spark/);
const few = await home(route({ '/api/pipeline/benchmarks/summary': { ok: true, trend: [],
  measures: [measure(null, null)] } }));
assert.match(tile(few, 'first'), /Not enough data: 3 of 5 checked tasks/);
console.log('ok first try');

// Spend: weekday, never a date; usage; mix colours and text dots
assert.match(tile(html, 'spend'), /\$5\.10 · Thursday highest/);
assert.doesNotMatch(tile(html, 'spend'), /2026-12/);
assert.match(tile(html, 'usage'), /62%/);
assert.match(tile(html, 'usage'), /Resets in 2h 10m/);
const mix = tile(html, 'mix');
assert.match(mix, /Claude 58% of steps/);
assert.equal((mix.match(/>●</g) || []).length, 3, 'text dots');
assert.match(mix, /color:var\(--run\)">●/);
assert.match(mix, /color:var\(--warn\)">●/);
assert.match(mix, /color:var\(--violet\)">●/);
const noProv = await home(route({ '/api/pipeline/studio/home/stats': { ok: true, spend: { weekUsd: null, days: [] },
  mix: { providers: [], notRecorded: 214 } } }));
assert.match(noProv, /214 steps today, provider not recorded\./);
assert.match(noProv, /price unknown/);
console.log('ok spend, usage and mix');

// Live agents: the main session is the Project manager, no task id, model not recorded
const main = await home(route({ '/api/pipeline/agents': { ok: true, agents: [agent(),
  agent({ key: 'm', role: 'main', taskId: null, provider: null, model: null, effort: null,
    doing: 'Handing out work' })] } }));
const rows = tile(main, 'agents');
assert.match(rows, /agent-name">Worker<\/span> <span class="agent-task">· task-4</);
assert.match(rows, /agent-name">Project manager<\/span>/);
assert.match(rows, /model not recorded/);
assert.equal((rows.match(/agent-task/g) || []).length, 1, 'main session shows no task id');
assert.doesNotMatch(text(rows), /unknown|not set/);
console.log('ok live agents');

// Feed: sentences, 4-row cap, 24 hour HH:MM, a skipped check has no row
const hhmm = (m) => new Date(NOW - m * 60_000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const feed = tile(await home(route(), [
  ev('verify', 5, { pass: true, durationMs: 0, skipped: true }, 'task-9'),
  ev('verify', 10, { pass: true, durationMs: 1 }, 'task-239'),
  ev('verify', 20, { pass: false, durationMs: 1 }, 'task-240'),
  ev('decision', 30, { action: 'decide', kind: 'escalation', ref: 'esc-12', verdict: 'approve', deciderKind: 'human' }),
  ev('task', 40, { action: 'block' }, 'task-242'),
  ev('verify', 50, { pass: true, durationMs: 1 }, 'task-1'),
]), 'feed');
const titles = [...feed.matchAll(/feed-title">([^<]*)</g)].map((m) => m[1]);
assert.deepEqual(titles, ['task-239 passed its check', 'task-240 check failed', 'Escalation approved: esc-12',
  'task-242 is blocked']);
assert.ok(!feed.includes('task-9'), 'skipped check has no row');
assert.deepEqual([...feed.matchAll(/feed-time">([^<]*)</g)].map((m) => m[1]), [10, 20, 30, 40].map(hhmm));
assert.match(tile(html, 'feed'), /Nothing has happened yet\./);
console.log('ok feed');
