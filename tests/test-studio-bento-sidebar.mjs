import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sidebarViewScript } from '../src/server/studio-ui/shell/sidebar-view.ts';
import { routerScript } from '../src/server/studio-ui/shell/router.ts';

// Run with `npx tsx tests/test-studio-bento-sidebar.mjs`.
console.log('--- Studio bento sidebar and redirects ---');

const order = [{ id: 'home', group: 'now', label: 'Home', icon: '' }];
const ctx = vm.createContext({
  Studio: { order, status: { isReady: () => false }, resolveHash: (h) => 'home' },
  esc: (v) => String(v),
  ui: { svg: () => '' },
});
vm.runInContext(sidebarViewScript, ctx);
const html = ctx.Studio.sidebarHtml({ model: null, view: 'home' });
for (const m of html.match(/<button[^>]*>/g)) assert.ok(m.includes('aria-label='), m);
assert.ok(html.includes('Ctrl K to jump anywhere'));
assert.ok(html.includes('Customize home'));
console.log('ok sidebar');

const src = routerScript.slice(routerScript.indexOf('var MOVED_HASHES'), routerScript.indexOf('function pageIds'));
const base = (h, ids) => (ids.includes(h.slice(1)) ? h.slice(1) : 'home');
const rctx = vm.createContext({ Studio: { resolveHash: base } });
vm.runInContext(src, rctx);
const all = ['home', 'agents', 'transcripts', 'benchmarks'];
for (const [h, to] of [['activity', 'transcripts'], ['team', 'agents'], ['scorecard', 'benchmarks'],
  ['flow', 'home'], ['worktrees', 'home']]) {
  assert.equal(rctx.Studio.resolveHash('#' + h, all), to, h);
}
assert.equal(rctx.Studio.resolveHash('#activity', ['home']), 'home');
assert.equal(rctx.Studio.resolveHash('#flow', ['home', 'flow']), 'flow', 'existing page stays');
console.log('ok redirects');
