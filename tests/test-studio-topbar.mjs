import assert from 'node:assert/strict';
import { renderStudioHtml } from '../src/server/studio-ui.ts';
import { triageScript } from '../src/server/studio-ui/shell/triage.ts';
import { dispatchScript } from '../src/server/studio-ui/shell/dispatch.ts';

// Run with `npx tsx tests/test-studio-topbar.mjs`.
console.log('--- Studio top bar ---');
const html = renderStudioHtml({ version: '1.0.0' });
const at = (s) => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i; };
const order = ['class="crumb"', 'id="btn-find"', 'id="btn-theme"', 'id="live"'];
assert.ok(!html.includes('id="t1-chip"'), 'no Tier 1 chip in the top bar');
for (let i = 1; i < order.length; i++) assert.ok(at(order[i - 1]) < at(order[i]), order[i]);
const btn = html.slice(at('id="btn-theme"'), at('id="live"'));
assert.ok(btn.includes('<svg') && btn.includes('<path'), 'theme icons');
assert.ok(!html.includes('id="btn-dispatch-next"'), 'no Dispatch button in the top bar');
assert.ok(!html.includes('id="queue-chip"') && !html.includes('id="queue-menu"'), 'no queue chip in the top bar');
assert.ok(at('</header>') < at('id="pulse"'));
assert.ok(html.includes('id="pulse" class="pulse-strip" aria-live="polite"'));
assert.ok(html.includes('class="wordmark"') && html.includes('class="wordmark is-rail"'));
assert.ok(!dispatchScript.includes('Nothing ready'));
assert.ok(!dispatchScript.includes('btn-dispatch-next'), 'dispatch script no longer drives a top bar button');
assert.ok(dispatchScript.includes('function openDispatchDialog'), 'the task drawer still dispatches');
assert.ok(!dispatchScript.includes('Abort agent run'));
assert.ok(!html.includes('gemini-3.8-flash'), 'markup names no model literal');
assert.ok(!triageScript.includes('gemini-3.8-flash'), 'triage script names no model literal');
new Function(dispatchScript);
console.log('ok: studio top bar');
