import assert from 'node:assert/strict';
import { tokensBaseCss } from '../dist/server/studio-ui/styles/tokens-base.js';
import { shellCss } from '../dist/server/studio-ui/styles/shell.js';
import { responsiveCss } from '../dist/server/studio-ui/styles/responsive.js';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { sidebarItems } from '../src/server/studio-ui/pages/index.ts';

// Run with `npx tsx tests/test-studio-bento-responsive.mjs`.
console.log('--- Studio bento responsive check at every laptop width ---');

// Media blocks of the bento rules, split into width range and body.
const bentoCss = responsiveCss.slice(responsiveCss.indexOf('/* Bento breakpoints */'));
const blocks = [...bentoCss.matchAll(/@media ([^{]+)\{\n((?:.*\n)*?)\}\n/g)].map((m) => ({
  min: Number((m[1].match(/min-width: (\d+)px/) || [0, 0])[1]),
  max: Number((m[1].match(/max-width: (\d+)px/) || [0, Infinity])[1]),
  body: m[2],
  query: m[1],
})).filter((b) => b.query.includes('width'));

function rulesAt(width) {
  return blocks.filter((b) => width >= b.min && width <= b.max).map((b) => b.body).join('\n');
}

function varAt(width, name, base) {
  const hits = [...rulesAt(width).matchAll(new RegExp(name + ': ([^;]+);', 'g'))];
  return hits.length ? hits[hits.length - 1][1].trim() : base;
}

assert.match(tokensBaseCss, /--bento-side-w: 240px; --bento-right-w: 360px/);
const baseCols = '4';
const widths = [
  [1920, '240px', '360px', '4'], [1600, '240px', '360px', '4'],
  [1599, '220px', '320px', '3'], [1440, '220px', '320px', '3'], [1400, '220px', '320px', '3'],
  [1399, '72px', '320px', '2'], [1280, '72px', '320px', '2'], [1100, '72px', '320px', '2'],
  [1099, '72px', '360px', '2'], [900, '72px', '360px', '2'], [721, '72px', '360px', '2'], [720, '72px', '360px', '1'],
  [719, '72px', '360px', '1'], [390, '72px', '360px', '1'],
];
for (const [w, side, right, cols] of widths) {
  assert.equal(varAt(w, '--bento-cols', baseCols), cols, w + ' columns');
  if (w >= 720) assert.equal(varAt(w, '--bento-side-w', '240px'), side, w + ' sidebar');
  if (w >= 1100) assert.equal(varAt(w, '--bento-right-w', '360px'), right, w + ' right panel');
}
console.log('ok columns and panel widths at each width');

// Right panel stacks under main below 1100px, full width on top under 720px.
for (const w of [1099, 900, 721]) {
  const css = rulesAt(w);
  assert.match(css, /\.bento-app \{ grid-template-columns: var\(--bento-side-w\) minmax\(0, 1fr\)/, w + ' two columns');
  assert.match(css, /#bento-right-panel \{ grid-column: 1 \/ -1/, w + ' right panel under sidebar and main');
}
assert.match(rulesAt(720), /\.bento-app \{ grid-template-columns: minmax\(0, 1fr\)/, '720 is one column');
assert.match(rulesAt(720), /#bento-right-panel \{ grid-column: auto/, '720 right panel under main');
for (const w of [1100, 1280, 1600]) {
  assert.ok(!rulesAt(w).includes('#bento-right-panel'), w + ' right panel stays beside main');
}
const narrow = rulesAt(600);
assert.match(narrow, /\.bento-app \{ grid-template-columns: minmax\(0, 1fr\)/);
assert.match(narrow, /\.bento-side \{ position: static/);
assert.match(narrow, /\.bento-side \.nav-text, \.bento-side \.nav-glabel \{ display: inline/);
assert.match(narrow, /\.tile\.span2, \.tile\.row2, \.tile\.full \{ grid-column: auto; grid-row: auto/);
console.log('ok stacking and span reset');

// Labels hide up to 1399px (rail) and show again under 720px.
assert.match(rulesAt(1399), /\.bento-side \.nav-text[^{]*\{ display: none/);
assert.match(rulesAt(1100), /\.bento-side \.nav-text[^{]*\{ display: none/);
assert.ok(!/nav-text[^{]*\{ display: none/.test(rulesAt(1400)), 'labels shown at 1400');
assert.ok(!/nav-text[^{]*\{ display: none/.test(rulesAt(1920)), 'labels shown at 1920');
console.log('ok labels hidden in the rail');

// Every nav item keeps an aria-label, so the icon rail stays usable.
const ctx = createStudio();
const html = run(ctx, 'Studio.sidebarHtml({ model: null, view: "home" })');
const buttons = html.match(/<button[^>]*>/g);
assert.ok(buttons.length >= 2, 'rail has buttons');
for (const b of buttons) assert.match(b, /aria-label="[^"]+"/, b);
// The rail lists the sidebar entries from the page records, not every page.
for (const item of sidebarItems) {
  const button = buttons.find((b) => b.includes(`data-go="${item.id}"`));
  assert.ok(button, 'rail button for ' + item.id);
  const spoken = item.label.replace(/&/g, 'and');
  assert.ok(button.includes(`aria-label="${spoken}`), `aria-label ${spoken}`);
}
console.log('ok every rail item keeps its aria-label');

// Tiles and wide content scroll sideways instead of squeezing.
assert.match(shellCss, /\.tile \{[^}]*overflow-x: auto/);
assert.match(shellCss, /repeat\(var\(--bento-cols\), minmax\(0, 1fr\)\)/);
assert.match(shellCss, /\.tile\.span2/);
console.log('ok sideways scroll inside tiles');

console.log('\nALL STUDIO BENTO RESPONSIVE TESTS PASSED');
