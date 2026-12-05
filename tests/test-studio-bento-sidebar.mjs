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

// Every class the sidebar emits needs a rule in the assembled stylesheet.
const { renderStudioHtml } = await import('../src/server/studio-ui.ts');
const page = renderStudioHtml();
const css = page.slice(page.indexOf('<style'), page.indexOf('</style>'));
const selectors = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]).filter((s) => !s.includes('#panel-'));
const hasRule = (cls) => selectors.some((s) => new RegExp(`\.${cls}(?![\w-])`).test(s));
// Hooks that need no style: none yet; add a class here with the reason when one appears.
const HOOKS = new Set();
const rich = vm.createContext({
  Studio: { order: [...order, { id: 'tasks', group: 'project', label: 'Tasks', icon: '' }],
    status: { isReady: () => true }, resolveHash: () => 'home' },
  esc: (v) => String(v),
  ui: { svg: () => '' },
});
vm.runInContext(sidebarViewScript, rich);
const model = { needsYou: [1], running: [1], tasks: [{}], reviewUnread: 2 };
const outputs = [
  html,
  rich.Studio.sidebarHtml({ model, view: 'tasks', worktreeCount: 3 }),
  rich.Studio.sidebarHtml({ model: { ...model, running: [] }, view: 'home' }),
  rich.Studio.sideFootHtml({ root: '/r', branch: 'dev' }),
];
const used = new Set();
for (const out of outputs) {
  for (const m of out.matchAll(/class="([^"]*)"/g)) m[1].split(/\s+/).filter(Boolean).forEach((c) => used.add(c));
}
assert.ok(used.has('nav-hint') && used.has('nav-badge'), 'collected sidebar classes');
const unstyled = [...used].filter((c) => !hasRule(c) && !HOOKS.has(c));
assert.deepEqual(unstyled, [], `classes without a stylesheet rule: ${unstyled.join(', ')}`);
console.log('ok every sidebar class has a rule');
