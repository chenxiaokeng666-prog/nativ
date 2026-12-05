import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { sidebarCss } from '../src/server/studio-ui/styles/sidebar.ts';

// Run with `npx tsx tests/test-studio-canvas-sidebar.mjs`.
console.log('--- Studio sidebar equals the canvas (BentoSidebar) ---');

const ctx = createStudio();
const side = (env) => {
  ctx.__env = env;
  return run(ctx, 'Studio.sidebarHtml(__env)');
};
const live = (agents) => run(ctx, `Studio.liveCount(${JSON.stringify(agents)})`);

const html = side({ model: { reviewUnread: 2 }, view: 'tasks', liveCount: 3 });
const labels = [...html.matchAll(/class="nav-text nav-grow">([^<]+)</g)].map((m) => m[1]);
assert.deepEqual(labels, ['Mission Control', 'Agents', 'Tasks', 'Review', 'Benchmarks', 'Transcripts',
  'Models &amp; providers']);
assert.doesNotMatch(html, /nav-glabel|Database/, 'no group headings and no Database item');
assert.match(html, /data-fact="live-agents">3 live</);
assert.match(html, /nav-pill"[^>]*>2</);
assert.match(html, /class="nav-hint"[^>]*data-palette="open"/, 'Ctrl K hint is a button');
assert.match(html, /Ctrl K to jump anywhere/);
assert.match(html, /data-customize="home"/);
assert.match(html, /<svg/, 'items carry line icons');
console.log('ok list');

const none = side({ model: { reviewUnread: 0 }, view: 'home', liveCount: 0 });
assert.doesNotMatch(none, /live<|nav-pill/, 'zero counts are hidden');
console.log('ok zero counts');

const worker = { state: 'busy' };
const main = { state: 'busy' };
assert.equal(live([worker, main, { state: 'idle' }]), 2, 'one worker plus the main session');
assert.match(side({ model: null, view: 'home', liveCount: live([worker, main]) }), />2 live</);
console.log('ok two live');

const rule = (re) => assert.match(sidebarCss, re);
rule(/\.bento-side \.nav-item \{[^}]*padding: 10px 12px;[^}]*border-radius: 10px/);
rule(/\.brand-mark \{[^}]*width: 28px;[^}]*border-radius: 8px/);
rule(/\.nav-pill \{[^}]*padding: 2px 8px;[^}]*border-radius: 99px/);
rule(/\.nav-foot \{ margin-top: auto;[^}]*gap: 8px/);
console.log('ok sidebar rules');
