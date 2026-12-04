import assert from 'node:assert/strict';
import vm from 'node:vm';
import { modelsScript } from '../src/server/studio-ui/pages/models/script.ts';

// Run with `npx tsx tests/test-studio-connect.mjs`.
console.log('--- Studio models connect ---');

let providers = [
  { id: 'codex-cli', label: 'Codex CLI', via: 'Codex CLI', state: 'signed-out', models: [] },
  { id: 'openai-api', label: 'OpenAI API', via: 'API key', state: 'signed-out', models: [] },
];
let page = null;
const posts = [];
let reply = { ok: true, body: { ok: true, state: 'connected' } };
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const Studio = {
  ui: { esc },
  tiles: { agentRow: () => '' },
  registerPage: (id, p) => { page = p; },
  repaint: () => {},
};
const api = (url) => Promise.resolve(url.includes('providers') ? { providers } : { settings: {}, defaults: {} });
const postJson = (url, body) => {
  posts.push({ url, body });
  if (reply.ok) return Promise.resolve(reply.body);
  const message = reply.body.error || reply.body.reason || 'Request failed';
  return Promise.reject(Object.assign(new Error(message), { code: reply.body.code, status: 400 }));
};
const window = { confirm: () => true };
const ctx = vm.createContext({ Studio, api, postJson, window, toast: () => {}, pipe: { session: { human: true } },
  Promise, JSON, Date, Number, Object });
vm.runInContext(modelsScript, ctx);
page.onShow();
await new Promise((r) => setTimeout(r, 0));

const attr = (map) => ({ getAttribute: (k) => map[k] });
let html = page.render();
assert.ok(html.includes('data-act="models-connect"'), 'cli connect button');
assert.ok(html.includes('type="password"') && html.includes('Save key'), 'api key field');
assert.ok(html.includes('never in this project'), 'helper line');

await page.actions['models-connect'](attr({ 'data-provider': 'codex-cli' }));
assert.equal(posts[0].url, '/api/pipeline/providers/connect');
assert.ok(page.render().includes('Connected'), 'cli connected');

reply = { ok: true, body: { ok: false, state: 'signed-out', reason: 'Window closed' } };
await page.actions['models-connect'](attr({ 'data-provider': 'codex-cli' }));
html = page.render();
assert.ok(html.includes('Failed: Window closed') && html.includes('>Retry<'), 'cli failed with retry');
console.log('ok cli states');

const keyEl = { getAttribute: () => 'openai-api',
  closest: () => ({ querySelector: () => ({ value: 'sk-test-value' }) }) };
reply = { ok: true, body: { ok: true, source: 'system credential store', present: true } };
providers = [providers[0], { ...providers[1], state: 'connected' }];
await page.actions['models-save-key'](keyEl);
assert.equal(posts.at(-1).body.key, 'sk-test-value');
html = page.render();
assert.ok(html.includes('Key saved in system credential store'), 'saved word');
assert.ok(html.includes('Disconnect'), 'disconnect button');
assert.ok(!html.includes('sk-test-value'), 'key never rendered');

reply = { ok: false, body: { code: 'CREDENTIAL_STORE_UNAVAILABLE', error: 'no store' } };
providers = [providers[0], { ...providers[1], state: 'signed-out' }];
await page.actions['models-refresh']();
await page.actions['models-save-key'](keyEl);
html = page.render();
assert.ok(html.includes('no system credential store on this machine'), 'store unavailable');
console.log('ok api states');
