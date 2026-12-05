import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { modelsCss } from '../src/server/studio-ui/pages/models/styles.ts';
import { modelsSettingsScript } from '../src/server/studio-ui/pages/models/settings.ts';

// Run with `npx tsx tests/test-studio-canvas-models.mjs`.
console.log('--- Studio Models equals the canvas (Bento-Models) ---');

const efforts = ['low', 'medium', 'high', 'max'];
const model = (id, locked = false, e = efforts) => ({ id, label: id, efforts: e, locked });
const providers = [
  { id: 'claude-cli', family: 'claude', label: 'Claude CLI', state: 'connected',
    models: [model('claude-opus-5-5'), model('claude-sonnet-5-5')] },
  { id: 'codex-cli', family: 'openai', label: 'Codex CLI', state: 'signed-out',
    models: [model('gpt-5', true)] }
];
const role = (provider, id, effort) => ({ provider, model: id, effort });
const settings = { roles: { architect: role('claude-cli', 'claude-opus-5-5', 'high'),
  pm: role('claude-cli', 'claude-sonnet-5-5', 'medium'), worker: role('codex-cli', 'gpt-5', 'medium'),
  researcher: role('claude-cli', null, null) } };
const agents = [{ role: 'architect', stats: { tasks: 4, costUsd: 2, runs: 4 } },
  { role: 'pm', stats: { tasks: 0, costUsd: 1044.19, runs: 40 } }];

async function render(extra = {}) {
  const ctx = createStudio();
  ctx.__p = providers;
  ctx.__a = agents;
  ctx.__api = () => Promise.resolve({ settings, defaults: {}, issues: [] });
  run(ctx, `var pipe = { providers: __p, providerErrors: {}, agents: { agents: __a },
    session: { human: true } }; var api = __api; var toast = function () {};
    var fetchPipeline = function () {}; var fetchProviderOne = function () {}; var setProvider = function () {};
    var setTimeout = function () {}; Studio.repaint = function () {};
    var document = { getElementById: function () { return null; }, addEventListener: function () {}, querySelector: function () { return null; } };`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'models').script));
  const def = ctx.Studio.pages.models;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  extra.before?.(def);
  return def.render({});
}
const row = (html, key) => {
  const at = html.indexOf(`data-role-row="${key}"`);
  assert.ok(at >= 0, `row ${key}`);
  const next = html.indexOf('data-role-row=', at + 10);
  return html.slice(at, next < 0 ? undefined : next);
};

const html = await render();
const keys = [...html.matchAll(/data-role-row="(\w+)"/g)].map((x) => x[1]);
assert.deepEqual(keys, ['architect', 'pm', 'worker', 'verifier', 'explorer', 'documenter', 'researcher', 'triage']);
assert.ok(html.includes('Looks things up') && html.includes('Sorts escalations'), 'extra roles');
assert.ok(!html.includes('More settings') && !html.includes('Tier 1 AI'), 'no fold, no Tier 1 row');
console.log('ok six canvas roles then the rest');

const worker = row(html, 'worker');
assert.ok(worker.includes('Builds one task · its helper agents use this model too'), 'job sentence');
assert.ok(worker.includes('>Model for Worker</label>') && worker.includes('aria-invalid="true"'));
assert.ok(worker.includes('role="radiogroup"') && worker.includes('aria-checked="true"'), 'effort switch');
assert.ok(worker.includes("You can&#39;t use openai · gpt-5.") && worker.includes('Use claude · opus-5-5 instead'));
assert.ok(worker.includes('How to get access') && worker.includes('unknown'), 'locked row words');
assert.ok(html.includes('Fix 1 locked model to save') && html.includes('aria-disabled="true"'), 'blocked save');
console.log('ok locked row and blocked save');

assert.ok(row(html, 'architect').includes('$0.50'), 'average per task');
assert.ok(row(html, 'pm').includes('$26'), 'runs when no checked tasks');
assert.ok(row(html, 'triage').includes('unknown'), 'unknown without spend');
console.log('ok est per task');

const effort = (key) => (row(html, key).match(/data-val="/g) || []).length;
assert.equal(effort('architect'), 4);
assert.match(modelsCss, /grid-template-columns: 170px minmax\(0, 1\.4fr\) minmax\(0, 1\.3fr\) 90px/);
assert.match(modelsCss, /min-height: 44px; border-radius: 10px/);
assert.match(modelsCss, /min-height: 38px/);
assert.match(modelsCss, /var\(--bad-soft\)[^}]*var\(--bad-line-strong\)[^}]*border-radius: 12px/);
console.log('ok canvas values');

// The number settings stay a renderer for the Settings dialog; the page never paints it.
assert.ok(modelsSettingsScript.includes('function numberSettings'));
assert.ok(!html.includes('class="settings"'));
console.log('ok settings renderer kept off the page');
