import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { prefsScript } from '../src/server/studio-ui/shell/prefs.ts';
import { commandsScript } from '../src/server/studio-ui/shell/commands.ts';
import { paintScript } from '../src/server/studio-ui/shell/paint.ts';
import { customizePage } from '../src/server/studio-ui/pages/customize/index.ts';

// Run with `npx tsx tests/test-studio-canvas-customize.mjs`.
console.log('--- Studio Customize equals the canvas (Bento-Customize) ---');

const attrs = {};
const store = {};
const toasts = [];
async function open({ human = true, fail = false } = {}) {
  const ctx = createStudio();
  ctx.pipe = { session: { human }, status: { projectName: 'proj' }, worktrees: [] };
  ctx.mainWorktree = () => ({ branch: 'dev', path: '/work/proj' });
  ctx.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  ctx.document = { documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } },
    getElementById: () => ({ getAttribute: (k) => (k === 'data-version' ? '9.9.9' : 'proj') }),
    addEventListener() {}, querySelectorAll: () => [] };
  ctx.esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  ctx.toast = (m, k) => toasts.push([m, k]);
  ctx.api = (url, opts) => (opts && fail ? Promise.reject(new Error('nope'))
    : Promise.resolve({ ok: true, tiles: ['agents', 'usage'], density: 'comfortable' }));
  vm.runInContext('Studio.onPaint = function () {}; Studio.repaint = function () {};'
    + 'Studio.theme = function () { return "system"; }; Studio.setTheme = function () {};', ctx);
  vm.runInContext(prefsScript, ctx);
  vm.runInContext(wrapPage(customizePage.script), ctx);
  const page = ctx.Studio.pages.customize;
  page.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return { ctx, page };
}
const el = (key) => ({ getAttribute: () => key });

const { ctx, page } = await open();
let html = page.render();
for (const word of ['Live agents', 'Usage window', 'Passed first try', 'Milestone progress', 'Spend this week',
  'Model mix', 'Just happened', 'Worktrees', 'Home preview · 2 tiles', 'Comfortable', 'Compact',
  'Show the right panel', 'Choose the tiles on your home screen.']) {
  assert.ok(html.includes(word), word);
}
assert.doesNotMatch(html, /Theme|cz-theme|About this workspace/, 'nothing below the canvas part');
assert.ok(html.trimEnd().endsWith('Show the right panel</label></section></div>'), 'panel choice is last');
assert.match(commandsScript, /id: 'theme-' \+ mode/, 'theme stays in Ctrl K');
for (const name of ['Light', 'Dark', 'System']) assert.ok(commandsScript.includes(`'${name}'`), name);
assert.match(paintScript, /parts = \[project, branch, 'v' \+ brand\.getAttribute\('data-version'\)\]/,
  'project, branch and version stay in the brand tooltip');
assert.match(html, /cz-tile span2">Live agents/, 'agents span 2');
assert.match(html, /aria-pressed="false"><span class="cz-check"><\/span>Worktrees/, 'worktrees off');
for (const fact of ['/work/proj', 'v9.9.9']) assert.ok(!html.includes(fact), `${fact} is not on the page`);

page.actions['cz-toggle'](el('feed'));
assert.match(page.render(), /Home preview · 3 tiles/, 'preview updates at once');

assert.equal(ctx.Studio.prefs.rightPanel, true);
ctx.Studio.setRightPanel(false);
assert.equal(attrs['data-right-panel'], 'off', 'off hides the panel');
assert.equal(JSON.parse(store['nativ-studio:prefs']).rightPanel, false, 'kept in this browser');
ctx.Studio.setRightPanel(true);
assert.equal(attrs['data-right-panel'], undefined);

const failing = await open({ fail: true });
failing.page.actions['cz-toggle'](el('mix'));
await new Promise((r) => setTimeout(r, 0));
assert.match(failing.page.render(), /Home preview · 2 tiles/, 'rolled back');
assert.equal(toasts.length, 1, 'with a toast');

const keyless = await open({ human: false });
html = keyless.page.render();
assert.match(html, /Open Studio from your own terminal to change these\./);
assert.ok((html.match(/disabled/g) || []).length >= 8, 'tiles are disabled');
assert.doesNotMatch(html, /type="checkbox"[^>]*disabled/, 'panel choice still works');
assert.doesNotMatch(html, /data-act="cz-theme"/, 'no theme switch here');

console.log('PASS');
