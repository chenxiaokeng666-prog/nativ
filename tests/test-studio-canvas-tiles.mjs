import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { tilesCss } from '../src/server/studio-ui/styles/tiles.ts';

// Run with `npx tsx tests/test-studio-canvas-tiles.mjs`.
console.log('--- Studio tile renderers equal the canvas (Bento-Home) ---');

const ctx = createStudio();
const tile = (name, arg) => {
  ctx.__arg = arg;
  return run(ctx, `Studio.tiles.${name}(__arg)`);
};
const count = (html, text) => html.split(text).length - 1;

const full = tile('agentRow', { name: 'Worker', provider: 'claude', model: 'sonnet-5-5', effort: 'med',
  initial: 'W', tint: { color: 'var(--run)', bg: 'var(--run-soft)' }, task: 'task-241', doing: 'Writing the page',
  bar: 58 });
assert.match(full, /class="agent-avatar"[^>]*>W</);
assert.match(full, /class="agent-task">· task-241</);
assert.match(full, /class="agent-doing">Writing the page</);
assert.match(full, /claude · sonnet-5-5 · med/);
assert.match(full, /class="agent-bar"><span style="width:58%"/);
assert.match(tilesCss, /\.agent-avatar \{[^}]*width: 36px;[^}]*height: 36px;[^}]*border-radius: 10px/);
assert.match(tilesCss, /\.agent-bar \{ height: 4px;[^}]*background: var\(--line\)/);
assert.match(tilesCss, /\.agent-row \{[^}]*gap: 12px;[^}]*padding: 12px;[^}]*border-radius: 12px/);
console.log('ok agent row');

const unknownBar = tile('agentRow', { name: 'W', provider: 'a', model: 'b', bar: 'unknown' });
assert.match(unknownBar, /agent-bar unknown"/);
assert.doesNotMatch(unknownBar, /width:\d+%/);
assert.match(tile('agentRow', { name: 'W', provider: 'a', model: 'b', bar: 'unknown', paused: true }), /unknown paused/);
assert.match(tilesCss, /prefers-reduced-motion[\s\S]*agent-bar\.unknown > span \{ animation: none/);
console.log('ok moving stripe');

const lost = tile('agentRow', { name: 'W', provider: null, model: null, effort: null });
assert.equal(count(lost, 'model not recorded'), 1);
const bare = tile('agentRow', { name: 'Worker', provider: 'a', model: 'b' });
assert.doesNotMatch(bare, /agent-task|agent-doing|agent-bar|agent-avatar/);
console.log('ok optional props');

const ring = tile('usageRing', { used: 62, limit: 100, resets: '2h 10m' });
assert.match(ring, /<svg class="usage-ring"[^>]*viewBox="0 0 120 120" width="112" height="112"/);
assert.match(ring, /r="48"[^>]*stroke-width="12"/);
assert.match(ring, /stroke-linecap="round" stroke-dasharray="187 302" transform="rotate\(-90 60 60\)"/);
assert.match(ring, /font-size="24" font-weight="600"[^>]*>62%</);
assert.match(ring, /font-size="10"[^>]*>used</);
assert.match(ring, /Resets in 2h 10m/);
assert.doesNotMatch(tile('usageRing', { used: 62, limit: 100 }), /Resets in/);
const empty = tile('usageRing', { used: null, limit: 0 });
assert.equal(count(empty, 'Usage share not measured yet</div>'), 1);
assert.doesNotMatch(empty, /stroke-dasharray|\d%/);
console.log('ok usage ring');

const stat = tile('stat', { label: 'Passed first try', value: '88%', hint: 'Up from 81% last milestone' });
assert.match(tilesCss, /\.stat-tile \.stat-value \{\s*order: -1;\s*font-size: 24px/);
assert.match(tilesCss, /\.tile \.stat-tile \{[^}]*padding: 0;[^}]*background: none;[^}]*border: 0;[^}]*border-radius: 0/);
const framed = tile('frame', { title: 'Passed first try', state: 'ready', body: stat });
assert.equal(count(framed, 'Passed first try'), 1);
assert.match(tilesCss, /section\.tile \{ padding: 18px; border-radius: 16px; \}/);
assert.match(tilesCss, /\.tile\[data-state="loading"\][^{]*\{ min-height: 160px/);
console.log('ok stat and frame');

const feed = tile('feedRow', { title: 'task-239 passed', time: '15:41', kind: 'ok' });
assert.match(feed, /class="feed-dot"/);
assert.match(tilesCss, /\.feed-dot \{[^}]*width: 8px; height: 8px; border-radius: 99px/);
assert.match(tilesCss, /\.feed-row\.feed-ok \.feed-dot \{ background: var\(--ok\)/);
console.log('ok feed row');
