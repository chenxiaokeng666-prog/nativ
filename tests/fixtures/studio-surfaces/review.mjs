// Surface for the Review page: ready, loading (the shell skeleton), empty and error.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const lesson = { id: 'ln-1', status: 'proposed', insight: 'Stub the clock', proposedBy: 'worker', taskId: 'task-1' };
const change = { id: 'pc-1', status: 'proposed', reason: 'Run task-2 after task-3',
  proposedBy: 'project manager', change: { addDependencies: ['task-3'] } };
const escalation = { id: 'esc-1', taskId: 'task-4', status: 'pending_review', reason: 'Remove a column',
  proposedPatch: { op: 'DROP', path: 'users.columns.sessions' } };
const credential = { id: 'esc-2', taskId: 'task-5', status: 'pending_review', type: 'missing_credential',
  reason: 'Needs a sign-in' };
const digest = [{ id: 'rd-1', decision: 'applied', decider: { kind: 'rule', rule: 'r' }, undo: {} }];

function page(data, error, key = true) {
  const ctx = createStudio();
  ctx.__data = data;
  ctx.__error = error;
  ctx.__key = key;
  run(ctx, `var pipe = { session: { human: __key }, digest: { entries: __data.digest, unread: 0 },
    lessons: __data.lessons, planChanges: __data.changes, escalations: __data.escalations,
    errors: { digest: __error }, loaded: {} }; var fetchPipeline = function () {};
    Studio.repaint = function () {}; var errorCard = function (w, m) { return '<p class="agents-error">' + m + '</p>'; };`);
  run(ctx, `Studio.reviewQueue = { low: [{ id: 'ln-1', kind: 'lesson', tag: 'Lesson', text: 'Stub the clock' },
    { id: 'pc-1', kind: 'plan_change', tag: 'Plan change', text: 'Run task-2 after task-3' }],
    one: [{ id: 'esc-1', tag: 'Escalation', text: 'x' }, { id: 'esc-2', tag: 'Escalation', text: 'y' }],
    count: 4, batch: null };`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'review').script));
  return `<div class="panel" id="panel-review">${ctx.Studio.pages.review.render({})}</div>`;
}

const full = { digest, lessons: [lesson], changes: [change], escalations: [escalation, credential] };
const none = { digest: [], lessons: [], changes: [], escalations: [] };
const shell = createStudio();

export const states = [
  { name: 'ready', html: page(full, null) },
  { name: 'loading', html: `<div class="panel" id="panel-review">${run(shell, 'Studio.ui.skeleton()')}</div>` },
  { name: 'empty', html: page(none, null, false) },
  { name: 'error', html: page(none, 'Server unreachable') }
];

export const wrapper = '{{content}}';

export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' },
  { class: 'agents-error', reason: 'Stand-in for the shared error card in this harness.' }
];
