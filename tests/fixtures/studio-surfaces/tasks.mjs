// Surface for the Tasks page: ready, loading (the shell skeleton), empty plan and a failed worktrees tab.
import { createStudio, loadModel, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const task = (id, status, deps = [], extra = {}) => ({
  id, title: `Title of ${id}`, status, assignedSubagent: 'worker', dependencies: deps, targetFiles: [],
  verificationCommand: 'true', notes: '', isAvailable: status === 'pending' && !deps.length, ...extra
});
const plan = { milestones: [{ id: 'm1', name: 'Build the board', status: 'in_progress', tasks: [
  task('t-1', 'completed'), task('t-2', 'in_progress'), task('t-3', 'in_progress'),
  task('t-4', 'pending', ['t-2']), task('t-5', 'blocked'), task('t-6', 'dropped')
] }], telemetry: { taskBreakdowns: [] }, runs: [{ taskId: 't-3', status: 'verifying',
  runId: 'run-3', model: 'claude-sonnet-5-5', startedAt: new Date().toISOString() }], escalations: [] };

async function page(data, tab) {
  const ctx = createStudio();
  ctx.localStorage = { getItem: () => tab || null, setItem: () => {} };
  ctx.toast = () => {};
  ctx.api = () => Promise.reject(new Error('Server unreachable'));
  loadModel(ctx, data);
  run(ctx, wrapPage(pages.find((p) => p.id === 'tasks').script));
  run(ctx, 'Studio.repaint = function () {};');
  if (tab === 'worktrees') {
    await run(ctx, 'Studio.pages.tasks.onShow()');
    await new Promise((r) => setTimeout(r, 0));
  }
  const body = run(ctx, 'Studio.pages.tasks.render({ model: Studio.model, state: Studio.state, ui: Studio.ui })');
  return `<div class="panel" id="panel-tasks">${body}</div>`;
}

const shell = createStudio();

export const states = [
  { name: 'ready', html: await page(plan) },
  { name: 'loading', html: `<div class="panel" id="panel-tasks">${run(shell, 'Studio.ui.skeleton()')}</div>` },
  { name: 'empty', html: await page({ milestones: [] }) },
  { name: 'error', html: await page(plan, 'worktrees') }
];

export const wrapper = '{{content}}';

export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' }
];
