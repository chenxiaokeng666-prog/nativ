// Surface for the Agents page: ready, loading (the shell skeleton), empty filter and error.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const stats = (tasks, rate, cost, runs) => ({ tasks, firstTryRate: rate, costUsd: cost, runs });
const agent = (key, role, state, extra = {}) => ({
  key, role, taskId: null, runId: null, provider: 'claude-cli', model: 'sonnet-5-5', effort: 'medium',
  state, step: null, doing: 'Idle', stats: stats(0, null, null, 0), ...extra
});
const agents = [
  agent('w', 'worker', 'working', { taskId: 'task-1', runId: 'run-1', step: 2, doing: 'Writing',
    stats: stats(4, 0.5, 1.5, 4) }),
  agent('a', 'architect', 'idle', { stats: stats(0, null, 1044.19, 40) }),
  agent('pm', 'pm', 'working', { provider: null, model: null, effort: null })
];

function page(data, error, filter) {
  const ctx = createStudio();
  ctx.__agents = data;
  ctx.__error = error;
  run(ctx, `var pipe = { agents: { agents: __agents, notRecorded: 28 }, errors: { agents: __error },
    loaded: { agents: true } }; var fetchPipeline = function () {}; Studio.repaint = function () {};`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'agents').script));
  const def = ctx.Studio.pages.agents;
  if (filter) def.actions['agents-filter']({ getAttribute: () => filter });
  return `<div class="panel" id="panel-agents">${def.render({})}</div>`;
}

const shell = createStudio();

export const states = [
  { name: 'ready', html: page(agents, null) },
  { name: 'loading', html: `<div class="panel" id="panel-agents">${run(shell, 'Studio.ui.skeleton()')}</div>` },
  { name: 'empty', html: page([agents[0]], null, 'idle') },
  { name: 'error', html: page([], 'Server unreachable') }
];

export const wrapper = '{{content}}';

export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' }
];
