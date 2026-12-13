import assert from 'node:assert/strict';
import { renderStudioHtml } from '../src/server/studio-ui.ts';
import { triageScript } from '../src/server/studio-ui/shell/triage.ts';
import { dispatchScript } from '../src/server/studio-ui/shell/dispatch.ts';

// Run with `npx tsx tests/test-studio-topbar.mjs`.
console.log('--- Studio top bar is gone ---');
const html = renderStudioHtml({ version: '1.0.0' });
for (const gone of ['class="top"', 'class="crumb"', 'id="crumb-view"', 'id="btn-find"', 'id="btn-theme"',
  'id="live"', 'id="live-dot"', 'id="live-label"', 'id="pulse"', 'pulse-strip', 'id="t1-chip"',
  'id="btn-dispatch-next"', 'id="queue-chip"', 'id="queue-menu"', '<header class="top']) {
  assert.ok(!html.includes(gone), 'the page has no ' + gone);
}
assert.ok(html.includes('class="brand-mark"') && html.includes('nativ studio'), 'the brand row is the n square and nativ studio');
assert.ok(!dispatchScript.includes('Nothing ready'));
assert.ok(!dispatchScript.includes('btn-dispatch-next'), 'dispatch script no longer drives a top bar button');
assert.ok(dispatchScript.includes('function openDispatchDialog'), 'the task drawer still dispatches');
assert.ok(!dispatchScript.includes('Abort agent run'));
assert.ok(!html.includes('gemini-3.8-flash'), 'markup names no model literal');
assert.ok(!triageScript.includes('gemini-3.8-flash'), 'triage script names no model literal');
for (const part of ['Find task', 'Switch light or dark', 'Ctrl+K</span>', 'Studio / ', 'data-state="connecting"',
  'ic-sun', 'ic-moon', 'Connecting</span>']) {
  assert.ok(!html.includes(part), 'the page has no top bar part: ' + part);
}
assert.ok(html.includes('id="bento-right-panel"'), 'the right panel replaces the top bar area');
assert.ok(!html.includes('<header class="top'), 'no sticky header');
assert.ok(!html.includes('top-right'), 'no top right group');
assert.ok(!html.includes('class="spacer"'), 'no spacer');
assert.ok(!html.includes('class="kbd"'), 'no key hint chip');
assert.ok(!html.includes('class="live"'), 'no live chip');
assert.ok(!html.includes('queue-banner-chip'), 'no queue chip in the banner');
assert.ok(html.includes('id="live-status"'), 'the live state is a hidden status region');
assert.ok(html.includes('id="queue-banner"'), 'the long pause banner stays');
new Function(dispatchScript);
console.log('ok: studio top bar is gone');
