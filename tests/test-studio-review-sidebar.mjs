import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sidebarViewScript } from '../src/server/studio-ui/shell/sidebar-view.ts';
import { shellCss } from '../src/server/studio-ui/styles/shell.ts';
import { sidebarCss } from '../src/server/studio-ui/styles/sidebar.ts';

// Run with `npx tsx tests/test-studio-review-sidebar.mjs`.
console.log('--- Studio review sidebar ---');

const order = [
  { id: 'home', group: 'now', label: 'Home', icon: '' },
  { id: 'review', group: 'now', label: 'Review', icon: '' },
];
const ctx = vm.createContext({
  Studio: { order, status: { isReady: () => false } },
  esc: (v) => String(v),
  ui: { line: () => '<svg></svg>' },
});
vm.runInContext(sidebarViewScript, ctx);
const sidebar = (model) => ctx.Studio.sidebarHtml({ model, view: 'home' });

const model = { needsYou: [], tasks: [], running: [], reviewUnread: 3 };
const withCount = sidebar(model);
assert.ok(withCount.includes('data-go="review"'), 'Review entry is listed');
assert.ok(/data-go="review"[\s\S]*?nav-pill"[^>]*>3</.test(withCount), 'Review shows the unread count');

const none = sidebar({ ...model, reviewUnread: 0 });
assert.ok(!/data-go="review"[\s\S]*?nav-pill/.test(none), 'no pill when nothing is unread');

assert.ok(/\.nav-pill \{[^}]*border-radius: 99px/.test(sidebarCss), 'the unread count is a warn pill');
assert.ok(!/#pulse/.test(shellCss), 'no pulse strip styles remain');
console.log('ok');
