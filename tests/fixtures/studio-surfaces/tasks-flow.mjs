// Surface for the Flow tab of Tasks: ready, loading (the shell skeleton), a milestone with no tasks,
// and no plan at all.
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
const tasks = [
  task('t-1', 'completed'), task('t-2', 'completed'), task('t-3', 'in_progress', ['t-1', 't-2']),
  task('t-4', 'in_progress', ['t-1']), task('t-5', 'pending', ['t-3']), task('t-6', 'blocked', ['t-5']),
  task('t-7', 'pending'), task('t-8', 'pending', ['t-1', 't-3', 't-6']), task('t-9', 'dropped')
];
const runs = [{ taskId: 't-4', status: 'verifying', runId: 'run-4', model: 'claude-sonnet-5-5',
  startedAt: new Date().toISOString() }];
const plan = (list) => ({ milestones: [{ id: 'm1', name: 'Build the graph', status: 'in_progress',
  tasks: list }], telemetry: { taskBreakdowns: [] }, runs, escalations: [] });

function page(data) {
  const ctx = createStudio();
  ctx.localStorage = { getItem: () => 'flow', setItem: () => {} };
  ctx.toast = () => {};
  ctx.api = () => Promise.reject(new Error('Server unreachable'));
  loadModel(ctx, data);
  run(ctx, wrapPage(pages.find((p) => p.id === 'flow').script));
  run(ctx, wrapPage(pages.find((p) => p.id === 'tasks').script));
  run(ctx, 'Studio.repaint = function () {};');
  const body = run(ctx, 'Studio.pages.tasks.render({ model: Studio.model, state: Studio.state, ui: Studio.ui })');
  return `<div class="panel" id="panel-tasks">${body}</div>`;
}

const shell = createStudio();

export const states = [
  { name: 'ready', html: page(plan(tasks)) },
  { name: 'loading', html: `<div class="panel" id="panel-tasks">${run(shell, 'Studio.ui.skeleton()')}</div>` },
  { name: 'empty', html: page(plan([])) },
  { name: 'error', html: page({ milestones: [] }) }
];

export const wrapper = '{{content}}';

export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' }
];
