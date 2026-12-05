import assert from 'node:assert/strict';
import vm from 'node:vm';
import { modelsScript } from '../src/server/studio-ui/pages/models/script.ts';
import { modelsPage } from '../src/server/studio-ui/pages/models/index.ts';
import { createStudio } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-models.mjs`.
console.log('--- Studio models page ---');

const providers = [
  { id: 'claude-cli', label: 'Claude CLI', via: 'Claude Code CLI', state: 'connected', expiresAt: null,
    models: [{ id: 'sonnet', label: 'Sonnet', efforts: ['low', 'medium', 'high'], locked: false },
      { id: 'opus', label: 'Opus', efforts: ['low', 'high', 'max'], locked: false }] },
  { id: 'codex-cli', label: 'Codex CLI', via: 'Codex CLI', state: 'signed-out', expiresAt: null,
    models: [{ id: 'gpt-5', label: 'GPT-5', efforts: ['low', 'high'], locked: true }] },
];
const settings = { roles: { worker: { provider: 'codex-cli', model: 'gpt-5', effort: 'high' },
  architect: { provider: 'claude-cli', model: 'opus', effort: 'max' } }, queue: { concurrency: 2 } };
const defaults = { queue: { concurrency: 2 }, routing: { allowStrongerModel: false } };

let page = null;
const puts = [];
const Studio = createStudio().Studio;
Studio.registerPage = (id, p) => { page = p; };
Studio.repaint = () => {};
Studio.state.view = 'models';
let putFail = null;
let getIssues = [];
const api = (url, opts) => {
  if (opts && opts.method === 'PUT') {
    puts.push(JSON.parse(opts.body));
    if (!putFail) return Promise.resolve({ ok: true });
    return Promise.reject(Object.assign(new Error('locked'), putFail));
  }
  return Promise.resolve({ settings, defaults, issues: getIssues });
};
const postJson = (url, body) => api(url, { method: 'POST', body: JSON.stringify(body) });
const pipe = { providers, providerErrors: {}, session: { human: true } };
const ctx = vm.createContext({ Studio, api, postJson, pipe, toast: () => {}, setTimeout: () => 0,
  fetchPipeline: () => Promise.resolve(), fetchProviderOne: () => Promise.resolve(), setProvider: () => {},
  Promise, JSON, Date, Number, Object });
vm.runInContext(modelsScript, ctx);
assert.equal(modelsPage.id, 'models');

page.onShow();
await new Promise((r) => setTimeout(r, 0));
let html = page.render();
assert.ok(html.includes('fam-name">Claude<') && html.includes('Not signed in'), 'family cards');
assert.ok(html.includes('<option value="claude-cli|opus" selected>claude · opus</option>'), 'saved model');
assert.ok(html.includes('>Model for Worker</label>'), 'labelled select');
assert.ok(html.includes('openai · gpt-5 (no access)'), 'locked option');
assert.ok(html.includes('aria-invalid="true"'), 'locked row invalid');
assert.ok(html.includes('You can&#39;t use openai · gpt-5.'), 'plain message');
assert.ok(html.includes('Fix 1 locked model to save'), 'blocked label');
assert.ok(/data-act="models-save" aria-disabled="true"/.test(html), 'save off');
assert.ok(!html.includes('More settings') && !html.includes('Default: 2'), 'no settings fold');
assert.ok(html.includes('role="radiogroup"') && html.includes('unknown'), 'effort switch and estimate');
console.log('ok locked state');

await page.actions['models-save']();
assert.equal(puts.length, 0, 'blocked save sends nothing');

page.actions['models-fallback']({ getAttribute: () => 'worker' });
html = page.render();
assert.ok(!html.includes('aria-invalid="true"'), 'fixed');
assert.ok(html.includes('Save team'));
const worker = html.slice(html.indexOf('data-role-row="worker"'), html.indexOf('data-role-row="verifier"'));
assert.ok(!worker.includes('>Max<') && worker.includes('>Medium<'), 'efforts follow the model');
console.log('ok fallback and efforts');

await page.actions['models-save']();
assert.equal(puts.length, 1);
assert.equal(puts[0].settings.roles.worker.model, 'sonnet');
console.log('ok save');

putFail = { code: 'LOCKED_MODEL', status: 403 };
getIssues = [{ role: 'worker', provider: 'codex-cli', model: 'gpt-5', message: "You can't use gpt-5." }];
page.actions['models-fallback']({ getAttribute: () => 'worker' });
await page.actions['models-save']();
assert.equal(puts.length, 2);
assert.ok(page.render().includes('You can&#39;t use gpt-5.'), 'server issues shown after refusal');
console.log('ok locked refusal');

// A provider that has not answered shows the saved model with "Checking..." and holds Save team.
pipe.providers = [providers[0]];
page.actions['models-fallback']({ getAttribute: () => 'worker' });
putFail = null;
pipe.providers = [];
html = page.render();
assert.ok(html.includes('claude · opus · Checking...'), 'saved model while checking');
assert.ok(/data-act="models-save" aria-disabled="true"/.test(html) && html.includes('>Checking...</button>'), 'save waits');
pipe.providers = providers;
console.log('ok checking providers');

// Without the session key the actions that need it are hidden.
pipe.session = { human: false };
html = page.render();
assert.ok(!html.includes('models-save') && !html.includes('models-refresh'), 'no save or refresh');
pipe.session = { human: true };
assert.ok(page.render().includes('models-refresh'), 'shown with the key');
console.log('ok session key');
