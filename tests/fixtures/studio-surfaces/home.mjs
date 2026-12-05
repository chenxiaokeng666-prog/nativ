// Surface for the Home page: ready, loading (the page skeleton), empty tiles and a failing tile.
import vm from 'node:vm';
import { createStudio, loadModel, NOW } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../../../src/server/studio-ui/pages/home/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const shell = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...shell.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const task = (id, status) => ({ id, title: 't', status, assignedSubagent: 'backend', dependencies: [] });
const plan = { milestones: [{ id: 'm1', name: 'M', tasks: [task('task-1', 'completed'), task('task-2', 'pending')] }],
  telemetry: { taskBreakdowns: [] }, runs: [], status: { styleDecisions: [] }, escalations: [], logTail: {} };
const agent = { key: 'k', role: 'worker', taskId: 'task-2', provider: 'claude-cli', model: 'claude-sonnet-5-5',
  effort: 'medium', state: 'working', step: 2, doing: 'Writing', stats: {} };
const event = (kind, data, id) => ({ v: 1, at: new Date(NOW).toISOString(), src: 'runner',
  lane: { kind: 'agent', id: 'a' }, kind, data, task: { id, via: 'worktree' } });
const ready = {
  '/api/pipeline/studio/home': { ok: true, tiles: ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed'] },
  '/api/pipeline/agents': { ok: true, agents: [agent] },
  '/api/pipeline/benchmarks/summary': { ok: true, measures: [{ id: 'firstTryRate', value: 0.8, last: 0.7 }],
    trend: [{ rate: 0.7 }, { rate: 0.8 }] },
  '/api/pipeline/usage': { ok: true, usage: { share: 0.5 }, resetsAt: new Date(NOW + 3_600_000).toISOString() },
  '/api/pipeline/studio/home/stats': { ok: true, spend: { weekUsd: 3, days: [{ day: '2026-12-03', usd: 3 }] },
    mix: { providers: [{ provider: 'claude', steps: 2, share: 1 }] } }
};
const empty = { ...ready,
  '/api/pipeline/agents': { ok: true, agents: [] },
  '/api/pipeline/benchmarks/summary': { ok: true, measures: [{ id: 'firstTryRate', value: null }], trend: [] },
  '/api/pipeline/usage': { ok: true, usage: { share: null }, resetsAt: null },
  '/api/pipeline/studio/home/stats': { ok: true, spend: { weekUsd: null, days: [] }, mix: { providers: [] } } };

async function page(routes, events) {
  const ctx = createStudio();
  ctx.pipe = { session: { human: true }, planChanges: [], lessons: [], queue: null,
    activity: { lanes: [], events, cursor: null, truncated: false } };
  ctx.api = (p) => (routes[p] instanceof Error ? Promise.reject(routes[p]) : Promise.resolve(routes[p]));
  loadModel(ctx, plan);
  vm.runInContext(wrapPage(homePage.script), ctx);
  ctx.Studio.repaint = () => {};
  const def = ctx.Studio.pages.home;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return { def, html: def.render({ model: ctx.Studio.model, state: ctx.Studio.state }) };
}
const wrap = (html) => `<div class="panel" id="panel-home">${html}</div>`;

const ok = await page(ready, [event('verify', { pass: true, durationMs: 1 }, 'task-1')]);
const none = await page(empty, []);
const bad = await page({ ...ready, '/api/pipeline/agents': new Error('Server unreachable') }, []);

export const states = [
  { name: 'ready', html: wrap(ok.html) },
  { name: 'loading', html: wrap(ok.def.skeleton()) },
  { name: 'empty', html: wrap(none.html) },
  { name: 'error', html: wrap(bad.html) }
];

export const wrapper = '<main class="page" id="main"><section class="page-view">{{content}}</section></main>';

export const hooks = [
  { class: 'feed-ok', reason: 'kind modifier a page may style; the shared row looks the same for every kind' },
  { class: 'feed-warn', reason: 'kind modifier a page may style; the shared row looks the same for every kind' },
  { class: 'feed-bad', reason: 'kind modifier a page may style; the shared row looks the same for every kind' },
  { class: 'skel-row', reason: 'Wrapper of the page skeleton row; only its child carries a rule.' }
];
