// Surface for the Worktrees tab of Tasks: ready cards, loading (the shell skeleton), none open, and a failed load.
import { createStudio, loadModel, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const plan = { milestones: [{ id: 'm1', name: 'Build the board', status: 'in_progress', tasks: [] }],
  telemetry: { taskBreakdowns: [] }, runs: [], escalations: [] };
const tree = (taskId, state, extra) => ({ taskId, branch: `agent/${taskId}`, isAgentWorktree: true,
  agent: 'worker', provider: 'claude', model: 'sonnet-5-5', state, ...extra });
const trees = [
  tree('t-1', 'working', { filesChanged: 2, aheadOfDev: 3 }),
  tree('t-2', 'checking', { filesChanged: 4, aheadOfDev: 1, provider: 'openai', model: 'gpt-5' }),
  tree('t-3', 'ready', { filesChanged: 3, aheadOfDev: 0 }),
  { branch: 'agent/loose-copy', isAgentWorktree: true, taskId: null, agent: null, provider: null,
    model: null, state: 'ready', filesChanged: 1, aheadOfDev: 2 }
];

async function page(answer) {
  const ctx = createStudio();
  ctx.localStorage = { getItem: () => 'worktrees', setItem: () => {} };
  ctx.toast = () => {};
  ctx.api = answer;
  loadModel(ctx, plan);
  run(ctx, wrapPage(pages.find((p) => p.id === 'tasks').script));
  run(ctx, 'Studio.repaint = function () {};');
  await run(ctx, 'Studio.pages.tasks.onShow()');
  await new Promise((r) => setTimeout(r, 0));
  const body = run(ctx, 'Studio.pages.tasks.render({ model: Studio.model, state: Studio.state, ui: Studio.ui })');
  return `<div class="panel" id="panel-tasks">${body}</div>`;
}

const shell = createStudio();

export const states = [
  { name: 'ready', html: await page(() => Promise.resolve({ worktrees: trees, baseBranch: 'dev' })) },
  { name: 'loading', html: `<div class="panel" id="panel-tasks">${run(shell, 'Studio.ui.skeleton()')}</div>` },
  { name: 'empty', html: await page(() => Promise.resolve({ worktrees: [] })) },
  { name: 'error', html: await page(() => Promise.reject(new Error('Server unreachable'))) }
];

export const wrapper = '{{content}}';

export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' }
];
