import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { renderStudioHtml } from '../src/server/studio-ui.ts';
import { paintScript } from '../src/server/studio-ui/shell/paint.ts';
import { dispatchScript } from '../src/server/studio-ui/shell/dispatch.ts';
import { syncScript } from '../src/server/studio-ui/shell/sync.ts';
import { shellCss } from '../src/server/studio-ui/styles/shell.ts';

// Run with `npx tsx tests/test-studio-frame.mjs`.
console.log('--- Studio page frame ---');

const html = renderStudioHtml({ version: '1.0.0' });
const at = (s) => { const i = html.indexOf(s); assert.ok(i >= 0, s); return i; };

// Three panels in order, nothing above or between them.
assert.ok(at('<aside class="side bento-side"') < at('<main class="page bento-main" id="main"'));
assert.ok(at('</main>') < at('<aside id="bento-right-panel"'));
assert.ok(at('<aside id="bento-right-panel"') < at('<div class="scrim"'));
assert.ok(html.includes('<aside id="bento-right-panel" aria-label="Decisions and messages">'));
assert.ok(at('<div class="bento-app">') < at('<aside class="side'), 'the sidebar is the first panel');
for (const gone of ['<header', 'pulse-strip', 'id="pulse"', 'function pulseParts(']) {
  assert.ok(!html.slice(at('<body>'), at('<div class="scrim"')).includes(gone), 'frame has no ' + gone);
}

// Banners sit inside main, above the first page view; the status region is screen-reader only.
assert.ok(at('id="main"') < at('id="banner"') && at('id="banner"') < at('id="panel-home"'));
assert.ok(at('id="queue-banner"') < at('id="panel-home"'));
assert.match(html, /id="banner-retry"/);
assert.match(html, /<p class="sr-only" id="live-status" role="status" aria-live="polite">/);
assert.match(html, /id="banner" role="alert" hidden/);

// Connection state: the status region announces live and offline, no dot or label exists.
assert.ok(syncScript.includes("$('live-status').textContent"));
assert.ok(!syncScript.includes("$('live')") && !syncScript.includes('live-dot') && !syncScript.includes('flashLive'));
assert.match(syncScript, /offline: 'Offline, retrying'/);

// Frame CSS: no max width, canvas paddings, no top bar rules.
assert.ok(!/\.top \{|\.crumb|\.pulse-strip|\.live-dot/.test(shellCss), 'no top bar, crumb, strip or dot styles');
assert.ok(!shellCss.includes('max-width: 1240px'));

// Repaint hooks (kept from the retired pulse suite): each hook runs inside paintChrome, guarded.
assert.ok(/Studio\.afterPaint\.forEach/.test(paintScript), 'paintChrome runs the hooks');
assert.ok(/try \{ fn\(\); \}/.test(paintScript), 'each hook is wrapped');
assert.ok(!/setInterval/.test(dispatchScript), 'dispatch no longer polls');
assert.ok(dispatchScript.includes('function openDispatchDialog'), 'dispatch stays in the task drawer');

const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
assert.ok(scripts.length > 0);
for (const s of scripts) new vm.Script(s);

const shellDir = new URL('../src/server/studio-ui/shell/', import.meta.url);
for (const f of ['format.ts', 'pipeline-state.ts']) {
  assert.ok(!readFileSync(new URL(f, shellDir), 'utf8').includes('–'), `${f}: no en dash`);
}
assert.ok(!shellCss.includes('break-all'), 'no break-all in shell CSS');
const sideSrc = readFileSync(new URL('sidebar-view.ts', shellDir), 'utf8');
assert.ok(!sideSrc.includes('benchmarkText'), 'no benchmarks badge');
for (const [name, src] of [['paint', paintScript], ['dispatch', dispatchScript], ['sync', syncScript]]) {
  assert.ok(!src.includes('`'), `${name}: no backticks`);
  assert.ok(!src.includes('${'), `${name}: no dollar-brace`);
}
console.log('PASS: studio page frame');
