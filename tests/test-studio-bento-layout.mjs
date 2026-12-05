import assert from 'node:assert/strict';
import { tokensBaseCss } from '../dist/server/studio-ui/styles/tokens-base.js';
import { shellCss } from '../dist/server/studio-ui/styles/shell.js';
import { responsiveCss } from '../dist/server/studio-ui/styles/responsive.js';

// Run with `npx tsx tests/test-studio-bento-layout.mjs`.
console.log('--- Studio bento tokens, three-panel layout, breakpoints ---');

for (const token of ['--surface-0', '--violet', '--violet-soft', '--prov-claude', '--prov-openai', '--prov-gemini', '--r-tile: 16px']) {
  assert.ok(tokensBaseCss.includes(token), token);
}
assert.ok(tokensBaseCss.includes('--surface-0: #f2f2f3'), 'light surface-0');
assert.ok(tokensBaseCss.includes('--surface-0: #141414'), 'dark surface-0');
assert.ok(tokensBaseCss.includes('--violet: #a78bfa') && tokensBaseCss.includes('--violet: #6d28d9'));
console.log('✔ tokens defined for light and dark');

assert.match(shellCss, /#bento-right-panel/);
assert.match(shellCss, /repeat\(var\(--bento-cols\), minmax\(0, 1fr\)\)/);
assert.match(shellCss, /grid-auto-flow: dense/);
assert.match(shellCss, /\.tile\.span2/);
assert.match(shellCss, /\.tile\.row2/);
assert.match(shellCss, /\.tile\.full/);
assert.match(shellCss, /\.tile \{[^}]*overflow-x: auto/);
console.log('✔ three panels, dense grid, spans, sideways scroll');

const rows = [
  ['min-width: 1400px) and (max-width: 1599px', '--bento-cols: 3', '220px', '320px'],
  ['min-width: 1100px) and (max-width: 1399px', '--bento-cols: 2', '72px', '320px'],
  ['min-width: 720px) and (max-width: 1099px', '--bento-cols: 2', '72px', null],
  ['max-width: 719px', '--bento-cols: 1', null, null],
];
for (const [query, cols, side, right] of rows) {
  const at = responsiveCss.indexOf(query);
  assert.ok(at >= 0, query);
  const block = responsiveCss.slice(at, at + 400);
  assert.ok(block.includes(cols), query + ' ' + cols);
  if (side) assert.ok(block.includes('--bento-side-w: ' + side));
  if (right) assert.ok(block.includes('--bento-right-w: ' + right));
}
assert.match(tokensBaseCss, /--bento-cols: 4/);
assert.match(tokensBaseCss, /--bento-side-w: 240px; --bento-right-w: 360px/);
assert.match(responsiveCss, /\.tile\.span2, \.tile\.row2, \.tile\.full \{ grid-column: auto; grid-row: auto/);
console.log('✔ each breakpoint row is a media rule');

console.log('\nALL STUDIO BENTO LAYOUT TESTS PASSED');
