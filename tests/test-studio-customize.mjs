import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { customizePage } from '../src/server/studio-ui/pages/customize/index.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';

// Run with `npx tsx tests/test-studio-customize.mjs`.
console.log('--- Studio customize page ---');

const calls = [];
const went = [];
const ctx = createStudio();
ctx.pipe = { session: { human: true }, status: { projectName: 'p' }, worktrees: [] };
ctx.mainWorktree = () => null;
ctx.document = { getElementById: () => null };
ctx.esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
ctx.toast = () => {};
ctx.api = (url, opts) => {
  calls.push({ url, opts });
  return Promise.resolve({ ok: true, tiles: ['agents', 'feed'], density: 'comfortable' });
};
vm.runInContext('Studio.repaint = function () {}; Studio.theme = function () { return "dark"; };'
  + 'Studio.prefs = { rightPanel: true }; Studio.setRightPanel = function () {};', ctx);
vm.runInContext(`Studio.go = function (id) { __went.push(id); };`, Object.assign(ctx, { __went: went }));
vm.runInContext(wrapPage(customizePage.script), ctx);
const page = ctx.Studio.pages.customize;

assert.equal(customizePage.id, 'customize');
assert.ok(pages.includes(customizePage));
assert.equal(customizePage.nav, false);

page.onShow();
await new Promise((r) => setTimeout(r, 0));
assert.equal(calls[0].url, '/api/pipeline/studio/home');

let html = page.render();
assert.match(html, /Customize home/);
assert.equal((html.match(/class="cz-tile /g) || []).length, 2, 'preview shows the enabled tiles');
assert.doesNotMatch(html, /cz-save|Cancel/, 'no Save or Cancel button');
assert.doesNotMatch(html, /Theme|cz-theme|About this workspace|cz-fact/, 'no theme or workspace part');
assert.equal(page.actions['cz-theme'], undefined, 'no theme action on this page');

const el = (key) => ({ getAttribute: () => key });
page.actions['cz-toggle'](el('mix'));
html = page.render();
assert.equal((html.match(/class="cz-tile /g) || []).length, 3, 'the preview follows at once');
assert.equal(calls[1].opts.method, 'PUT', 'the toggle saves at once');
assert.deepEqual(JSON.parse(calls[1].opts.body), { tiles: ['agents', 'feed', 'mix'], density: 'comfortable' });
await new Promise((r) => setTimeout(r, 0));

page.actions['cz-density'](el('compact'));
assert.deepEqual(JSON.parse(calls[2].opts.body), { tiles: ['agents', 'feed', 'mix'], density: 'compact' });
assert.deepEqual(went, [], 'saving does not leave the screen');

console.log('Studio customize page passed');
