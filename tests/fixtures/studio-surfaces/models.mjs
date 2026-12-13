// Surface for the Models page: family cards ready, checking, no answer and with the steps open.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const model = { id: 'sonnet', label: 'Sonnet', efforts: ['low', 'high'], locked: false };
const prov = (id, family, state, models = []) => ({ id, family, label: id, via: 'cli', state, expiresAt: null,
  models });
const answered = [prov('claude-cli', 'claude', 'connected', [model]), prov('claude-api', 'claude', 'signed-out'),
  prov('codex-cli', 'openai', 'signed-out'), prov('openai-api', 'openai', 'signed-out'),
  prov('gemini-cli', 'gemini', 'connected', [model]), prov('gemini-api', 'gemini', 'signed-out'),
  prov('antigravity-cli', 'antigravity', 'signed-out')];

const locked = { id: 'gpt-5', label: 'GPT-5', efforts: ['low', 'high'], locked: true };
const withLocked = [...answered.slice(0, 2), prov('codex-cli', 'openai', 'signed-out', [locked]),
  ...answered.slice(3)];
const role = (provider, id, effort) => ({ provider, model: id, effort });
const settings = { roles: { architect: role('claude-cli', 'sonnet', 'high'),
  worker: role('codex-cli', 'gpt-5', 'low'), pm: role('claude-cli', null, null) } };
const agents = [{ key: 'a', role: 'architect', stats: { tasks: 4, costUsd: 2, runs: 4 } }];

// The settings request answers, never answers, or fails, as each state needs.
const replies = {
  ready: () => Promise.resolve({ settings, defaults: {}, issues: [] }),
  empty: () => Promise.resolve({ settings: { roles: {} }, defaults: {}, issues: [] }),
  loading: () => new Promise(() => {}),
  error: () => Promise.reject(new Error('Server unreachable'))
};

async function page(providers, errors, mode, open) {
  const ctx = createStudio();
  ctx.__p = providers;
  ctx.__e = errors;
  ctx.__a = agents;
  ctx.__api = replies[mode];
  run(ctx, `var pipe = { providers: __p, providerErrors: __e, agents: { agents: __a }, session: { human: true } };
    var api = __api; var toast = function () {};
    var fetchPipeline = function () {}; var fetchProviderOne = function () {}; var setProvider = function () {};
    var setTimeout = function () {}; Studio.repaint = function () {};`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'models').script));
  run(ctx, 'var document = { getElementById: function () { return null; }, querySelector: function () { return null; } };');
  const def = ctx.Studio.pages.models;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  if (open) def.actions['models-access']({ getAttribute: () => open });
  return `<div class="panel" id="panel-models">${def.render({})}</div>`;
}
const failed = Object.fromEntries(answered.map((p) => [p.id, 'No answer in time']));

export const states = [
  { name: 'ready', html: await page(withLocked, {}, 'ready') },
  { name: 'open', html: await page(answered, {}, 'ready', 'openai') },
  { name: 'loading', html: await page(answered, {}, 'loading') },
  { name: 'empty', html: await page(answered, {}, 'empty') },
  { name: 'error', html: await page([], failed, 'error') }
];

export const wrapper = '{{content}}';
export const hooks = [];
