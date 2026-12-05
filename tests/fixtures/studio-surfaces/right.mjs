// Surface for the live right panel: needs-you cards and the review row, in the panel they render in.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const page = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const ctx = createStudio();
const card = { id: 'c', kind: 'provider_auth', provider: 'claude-cli', message: 'm', roles: ['worker'],
  runIds: [], taskIds: [], raisedAt: 'x', resolvedAt: null,
  actions: [{ id: 'sign_in', label: 'Sign in again', recommended: true }, { id: 'move_provider', label: 'Move' }] };
const providers = [{ id: 'gemini-cli', family: 'gemini', state: 'connected' }];
const low = [{ id: 'l', kind: 'lesson' }, { id: 'p', kind: 'plan_change' }];
const panel = (env) => {
  ctx.__env = { attention: [card], providers, hasKey: true, now: 0, pending: {}, loaded: { attention: true },
    errors: {}, queue: { low, one: [], batch: null }, ...env };
  return `<aside id="bento-right-panel">${run(ctx, 'Studio.right.panel(__env)')}</aside>`;
};

export const states = [
  { name: 'ready', html: panel({}) },
  { name: 'no-key', html: panel({ hasKey: false }) },
  { name: 'pending', html: panel({ pending: { 'c:sign_in': true },
    queue: { low: [], one: [], batch: { id: null, at: new Date(0).toISOString(), items: [1], pending: true } } }) },
  { name: 'loading', html: panel({ loaded: {} }) },
  { name: 'empty', html: panel({ attention: [], queue: { low: [], one: [], batch: null } }) },
  { name: 'error', html: panel({ loaded: {}, errors: { attention: 'down' } }) }
];

export const wrapper = '{{content}}';

// Classes a script reads or that need no style. Each needs a reason.
export const hooks = [];
