// Surface for the shared tiles and right-panel cards, built with the real renderers.
import { createStudio, run } from '../../helpers/studio-harness.mjs';

const ctx = createStudio();
const call = (path, arg) => {
  ctx.__arg = arg;
  return run(ctx, `Studio.${path}(__arg)`);
};
const tile = (name, p) => call(`tiles.${name}`, p);
const right = (name, p) => call(`right.${name}`, p);
const frame = (state, extra) => tile('frame', { title: 't', state, emptyText: 'None', body: '<i>x</i>', ...extra });

const card = { id: 'c', kind: 'auth', message: 'm', provider: 'claude', actions: [
  { id: 'a', label: 'Go', recommended: true }, { id: 'b', label: 'No' }] };
const agents = [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }];
const msgs = [
  { id: '1', at: '', from: 'owner', text: 'hi', deliveredAt: '2026-01-01', step: 2 },
  { id: '2', at: '', from: 'owner', text: 'yo', sending: true },
];
const batch = { id: 'b', at: new Date(0).toISOString(), items: [1, 2] };
const both = (fn) => [true, false].map(fn).join('');

const body = (parts) => `<div class="bento-grid">${parts.join('')}</div>`;

export const states = [
  { name: 'ready', html: body([
    ...['claude', 'openai', 'gemini'].map((provider) =>
      tile('agentRow', { name: 'w', provider, model: 'm', effort: 'low', status: 'busy' })),
    tile('agentRow', { name: 'w', provider: 'claude', model: 'opus', effort: 'high' }),
    tile('agentRow', { name: 'Worker', provider: 'claude', model: 'm', initial: 'W', task: 'task-1',
      doing: 'Writing', bar: 'unknown' }),
    tile('agentRow', { name: 'Worker', provider: null, model: null, bar: 40 }),
    tile('usageRing', { used: 5, limit: 10, label: 'used', resets: '2h' }),
    tile('usageRing', { used: null, limit: 0 }),
    tile('stat', { label: 'a', value: 1, unit: 'x', hint: 'h' }),
    tile('progress', { label: 'm', done: 1, total: 4 }),
    tile('feedRow', { title: 't', detail: 'd', time: '1m', kind: 'ok' }),
    frame('ready', { size: 'span2' }), frame('ready', { size: 'row2' }), frame('ready', { size: 'full' }),
  ]) },
  { name: 'loading', html: body([frame('loading'), frame('loading', { size: 'row2' })]) },
  { name: 'empty', html: body([frame('empty'), tile('stat', { label: 'a', value: null }),
    tile('feedRow', { title: 't' })]) },
  { name: 'error', html: body([frame('error')]) },
  { name: 'right-panel', html: both((hasKey) =>
    right('needsYou', { cards: [card], rows: [{ id: 'r', kind: 'k', text: 't' }], hasKey })
    + right('reviewSummary', { lessons: 1, planChanges: 1, batch: null, hasKey, now: 0 })
    + right('reviewSummary', { lessons: 0, planChanges: 0, batch, hasKey, now: 0 })
    + right('messageAgent', { agents, selected: 'a', messages: msgs, agentStep: 3, hasKey, error: 'oops' })
    + right('messageAgent', { agents, selected: 'b', messages: [], agentStep: 0, hasKey })) },
];

// Where the page puts these tiles: the main column inside a page view.
export const wrapper = '<main class="page" id="main"><section class="page-view" id="panel-home">'
  + '{{content}}</section></main>';

// Classes a script reads or that need no style. Each needs a reason.
export const hooks = [
  { class: 'feed-ok', reason: 'kind modifier a page may style; the shared row looks the same for every kind' },
];
// Real gaps the guard found in the right-panel cards. The right panel is not mounted in the
// shell yet, so these stay listed until its styling task adds rules where it renders.
hooks.push(
  { class: 'bad', reason: 'GAP: message-agent error has no rule outside #pulse, .heal-checks and #panel-transcripts' },
  { class: 'review-summary', reason: 'GAP: only styled under #panel-review, but the right panel renders it' },
  { class: 'done', reason: 'GAP: modifier on review-summary with no rule anywhere' },
);
