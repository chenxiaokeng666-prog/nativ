import assert from 'node:assert/strict';
import vm from 'node:vm';
import { customizeScript } from '../src/server/studio-ui/pages/customize/script.ts';
import { customizePage } from '../src/server/studio-ui/pages/customize/index.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';

// Run with `npx tsx tests/test-studio-customize.mjs`.
console.log('--- Studio customize page ---');

let page = null;
const calls = [];
const went = [];
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const Studio = { registerPage: (id, p) => { page = p; }, repaint: () => {}, go: (id) => went.push(id) };
const api = (url, opts) => {
  calls.push({ url, opts });
  return Promise.resolve({ ok: true, tiles: ['agents', 'feed'], density: 'comfortable' });
};
const ctx = vm.createContext({ Studio, api, esc, toast: () => {} });
vm.runInContext(customizeScript, ctx);

assert.equal(customizePage.id, 'customize');
assert.ok(pages.includes(customizePage));
assert.equal(customizePage.nav, false);

page.onShow();
await new Promise((r) => setTimeout(r, 0));
assert.equal(calls[0].url, '/api/pipeline/studio/home');

let html = page.render();
assert.match(html, /Customize home/);
assert.equal((html.match(/cz-tile/g) || []).length, 2, 'preview shows the enabled tiles');

const el = (key) => ({ getAttribute: () => key });
page.actions['cz-toggle'](el('mix'));
page.actions['cz-density'](el('compact'));
html = page.render();
assert.equal((html.match(/class="cz-tile/g) || []).length, 3);
assert.match(html, /cz-preview compact/);

page.actions['cz-save']();
await new Promise((r) => setTimeout(r, 0));
const save = calls[1];
assert.equal(save.opts.method, 'PUT');
assert.deepEqual(JSON.parse(save.opts.body), { tiles: ['agents', 'feed', 'mix'], density: 'compact' });
assert.deepEqual(went, ['home']);

console.log('Studio customize page passed');
