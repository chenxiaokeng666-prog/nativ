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

function page(providers, errors, open) {
  const ctx = createStudio();
  ctx.__p = providers;
  ctx.__e = errors;
  run(ctx, `var pipe = { providers: __p, providerErrors: __e, session: { human: true } };
    var fetchPipeline = function () {}; var fetchProviderOne = function () {}; var setProvider = function () {};
    var setTimeout = function () {}; Studio.repaint = function () {};`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'models').script));
  run(ctx, 'var document = { getElementById: function () { return null; } };');
  const def = ctx.Studio.pages.models;
  if (open) def.actions['models-access']({ getAttribute: () => open });
  return `<div class="panel" id="panel-models">${def.render({})}</div>`;
}
const failed = Object.fromEntries(answered.map((p) => [p.id, 'No answer in time']));

export const states = [
  { name: 'ready', html: page(answered, {}) },
  { name: 'open', html: page(answered, {}, 'openai') },
  { name: 'none', html: page([], failed) }
];

export const wrapper = '{{content}}';
export const hooks = [];
