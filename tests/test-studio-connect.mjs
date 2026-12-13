import assert from 'node:assert/strict';
import vm from 'node:vm';
import { modelsScript } from '../src/server/studio-ui/pages/models/script.ts';
import { createStudio } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-connect.mjs`.
console.log('--- Studio models connect ---');

let providers = [
  { id: 'codex-cli', family: 'openai', label: 'Codex CLI', via: 'Codex CLI', state: 'signed-out', models: [] },
  { id: 'openai-api', family: 'openai', label: 'OpenAI API', via: 'API key', state: 'signed-out', models: [] },
];
let page = null;
const posts = [];
let reply = { ok: true, body: { ok: true, state: 'connected' } };
const Studio = createStudio().Studio;
Studio.registerPage = (id, p) => { page = p; };
Studio.repaint = () => {};
Studio.state.view = 'models';
// The page paints card parts in place, so the test gives it a panel with the parts.
const parts = {};
const panel = { querySelector: (sel) => {
  const f = /data-family="(\w+)"/.exec(sel)[1];
  const part = /data-part="(\w+)"/.exec(sel)[1];
  return (parts[f + part] = parts[f + part] || { innerHTML: '' });
} };
const document = { getElementById: () => panel, addEventListener: () => {} };
const api = () => Promise.resolve({ settings: {}, defaults: {} });
const postJson = (url, body) => {
  posts.push({ url, body });
  if (url.endsWith('/refresh')) return Promise.resolve({ providers });
  if (reply.ok) return Promise.resolve(reply.body);
  const message = reply.body.error || reply.body.reason || 'Request failed';
  return Promise.reject(Object.assign(new Error(message), { code: reply.body.code, status: 400 }));
};
const window = { confirm: () => true };
const pipe = { providers, providerErrors: {}, session: { human: true } };
const ctx = vm.createContext({ Studio, api, postJson, window, document, toast: () => {}, pipe,
  setTimeout: () => 0, fetchPipeline: () => Promise.resolve(),
  fetchProviderOne: () => Promise.resolve(),
  setProvider: (p) => { pipe.providers = pipe.providers.map((x) => (x.id === p.id ? p : x)); },
  Promise, JSON, Date, Number, Object });
vm.runInContext(modelsScript, ctx);
page.onShow();
await new Promise((r) => setTimeout(r, 0));
page.actions['models-access']({ getAttribute: () => 'openai' });

const attr = (map) => ({ getAttribute: (k) => map[k] });
let html = parts.openaiform.innerHTML;
assert.ok(html.includes('data-act="models-connect"'), 'cli connect button');
assert.ok(html.includes('type="password"') && html.includes('Save key'), 'api key field');
assert.ok(html.includes('never in this project'), 'helper line');

await page.actions['models-connect'](attr({ 'data-provider': 'codex-cli' }));
assert.equal(posts[0].url, '/api/pipeline/providers/connect');
assert.ok(parts.openaiform.innerHTML.includes('Connected'), 'cli connected');

reply = { ok: true, body: { ok: false, state: 'signed-out', reason: 'Window closed' } };
await page.actions['models-connect'](attr({ 'data-provider': 'codex-cli' }));
html = parts.openaiform.innerHTML;
assert.ok(html.includes('Failed: Window closed') && html.includes('>Retry<'), 'cli failed with retry');
console.log('ok cli states');

const keyEl = { getAttribute: () => 'openai-api',
  closest: () => ({ querySelector: () => ({ value: 'sk-test-value' }) }) };
reply = { ok: true, body: { ok: true, source: 'system credential store', present: true } };
providers = [providers[0], { ...providers[1], state: 'connected' }];
await page.actions['models-save-key'](keyEl);
assert.equal(posts.filter((p) => p.url.endsWith('/key')).at(-1).body.key, 'sk-test-value');
html = parts.openaiform.innerHTML;
assert.ok(html.includes('Key saved in system credential store'), 'saved word');
assert.ok(html.includes('Disconnect'), 'disconnect button');
assert.ok(!html.includes('sk-test-value'), 'key never rendered');

reply = { ok: false, body: { code: 'CREDENTIAL_STORE_UNAVAILABLE', error: 'no store' } };
providers = [providers[0], { ...providers[1], state: 'signed-out' }];
await page.actions['models-refresh']();
await page.actions['models-save-key'](keyEl);
html = parts.openaiform.innerHTML;
assert.ok(html.includes('no system credential store on this machine'), 'store unavailable');
console.log('ok api states');

// Ctrl K entry point: opens the family's form, and a connected family can disconnect there.
const went = [];
Studio.go = (v) => went.push(v);
providers = [providers[0], { ...providers[1], state: 'connected', keySource: 'system credential store' }];
pipe.providers = providers;
Studio.openProviderForm('openai');
assert.deepEqual(went, ['models'], 'opens Models');
assert.ok(parts.openaiform.innerHTML.includes('Disconnect'), 'form open in the card');
assert.ok(parts.openaihead.innerHTML.includes('Re-check'), 'card button stays Re-check');
reply = { ok: true, body: { ok: true } };
await page.actions['models-disconnect'](attr({ 'data-provider': 'openai-api' }));
assert.ok(posts.some((p) => p.url === '/api/pipeline/providers/disconnect'), 'disconnect route');
assert.ok(!parts.openaiform.innerHTML.includes('sk-test-value'), 'no key shown');
console.log('ok ctrl k connect');
