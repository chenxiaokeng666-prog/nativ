import assert from 'node:assert/strict';
import { checkSurface, checkHooks, matches, parseHtml, parseCss, undefinedVars } from './helpers/style-match.mjs';

// Run with `npx tsx tests/test-studio-style-match.mjs`.
console.log('--- Studio style matcher ---');

const check = (css, html, extra = {}) =>
  checkSurface({ css, states: [{ name: 's', html }], themes: ['dark'], ...extra });
const TOKENS = ':root { --a: 1; }';

// Class with no rule.
let p = check(`${TOKENS} .x { color: red; }`, '<div class="x y"></div>');
assert.equal(p.length, 1);
assert.match(p[0], /class "y"/);

// Rule scoped to another ancestor does not count; the right ancestor does.
const scoped = `${TOKENS} .flow-view .card { color: red; }`;
p = check(scoped, '<div class="card"></div>');
assert.equal(p.length, 1);
assert.match(p[0], /Rules exist only elsewhere: \.flow-view \.card/);
assert.deepEqual(check(scoped, '<div class="flow-view"><div class="card"></div></div>').length, 1);
const nested = '<div class="flow-view"><p><b class="card"></b></p></div>';
assert.deepEqual(check(`${scoped} .flow-view { top: 0; }`, nested), []);

// The real bug: rules under #panel-flow, markup inside #panel-tasks.
const flowCss = `${TOKENS} #panel-flow .flow-view .node { color: red; } #panel-flow .flow-view { top: 0; }`;
const flowHtml = '<div class="flow-view"><div class="node"></div></div>';
assert.equal(check(flowCss, `<section id="panel-tasks">${flowHtml}</section>`).length, 2);
assert.deepEqual(check(flowCss, `<section id="panel-flow">${flowHtml}</section>`), []);

// Rules only inside a media block still count.
assert.deepEqual(check(`${TOKENS} @media (max-width: 600px) { @media (hover: hover) { .m { color: red; } } }`,
  '<i class="m"></i>'), []);
assert.equal(parseCss('@keyframes k { from { top: 0; } } .a { top: 1px; }').length, 1);

// Selector features.
const el = (html, cls) => parseHtml(html).all.find((e) => e.classes.includes(cls));
const dom = '<ul class="l"><li class="a"></li><li class="b" data-k="v" hidden></li><li class="c"></li></ul>';
assert.ok(matches(el(dom, 'b'), '.l > .b'));
assert.ok(!matches(el(dom, 'b'), 'body > .b'));
assert.ok(matches(el(dom, 'b'), '.a + .b'));
assert.ok(matches(el(dom, 'c'), '.a ~ .c'));
assert.ok(!matches(el(dom, 'a'), '.b ~ .a'));
assert.ok(matches(el(dom, 'b'), 'li.b[data-k="v"][hidden], .nope'));
assert.ok(!matches(el(dom, 'a'), 'li[data-k]'));
assert.ok(matches(el(dom, 'a'), '.a:first-child'));
assert.ok(matches(el(dom, 'c'), '.c:last-child'));
assert.ok(matches(el(dom, 'b'), 'li:nth-child(2)') && matches(el(dom, 'b'), 'li:nth-child(even)'));
assert.ok(matches(el(dom, 'a'), '.a:not(.b):not([hidden])'));
assert.ok(!matches(el(dom, 'b'), '.b:not([hidden])'));
assert.ok(matches(el(dom, 'a'), '.a:hover::before'));
assert.ok(matches(el(dom, 'l'), '.l:has(> .b)') && !matches(el(dom, 'l'), '.l:has(> .zz)'));
assert.ok(matches(parseHtml(dom, { theme: 'light' }).root, ':root[data-theme="light"]'));
assert.ok(!matches(parseHtml(dom, { theme: 'dark' }).root, ':root:not([data-theme="dark"])'));

// Unsupported selectors fail loudly.
assert.throws(() => matches(el(dom, 'a'), '.a:nth-of-type(2)'), /Unsupported selector/);
assert.throws(() => check('.a:bogus { top: 0; }', '<i class="a"></i>'), /Unsupported selector/);

// Tokens: undefined in a rule and in an inline style; fallback follows the spec.
p = check(`${TOKENS} .t { color: var(--missing); }`, '<i class="t"></i>');
assert.equal(p.length, 1);
assert.match(p[0], /--missing/);
assert.match(check(TOKENS, '<i style="color: var(--nope)"></i>')[0], /inline style.*--nope/);
assert.deepEqual(check(TOKENS, '<i style="color: var(--a)"></i>'), []);
assert.deepEqual(check(`${TOKENS} .t { color: var(--missing, red); }`, '<i class="t"></i>'), []);
assert.equal(check(`${TOKENS} .t { color: var(--missing, var(--also)); }`, '<i class="t"></i>').length, 1);
assert.deepEqual(undefinedVars('var(--a) var(--b, 1px)', (n) => n === '--a'), []);
// A token set only in the light theme block is undefined in dark.
const themed = ':root[data-theme="light"] { --lt: 1; } .t { color: var(--lt); }';
const both = checkSurface({ css: themed, states: [{ name: 's', html: '<i class="t"></i>' }] });
assert.equal(both.length, 1);
assert.match(both[0], /\(dark\)/);

// Script hooks: listed with a reason are skipped; without a reason refused.
const listed = { hooks: [{ class: 'js-hook', reason: 'script reads it' }] };
const hooked = check(TOKENS, '<i class="js-hook"></i>', listed);
assert.deepEqual(hooked, []);
assert.throws(() => check(TOKENS, '<i class="js-hook"></i>', { hooks: [{ class: 'js-hook' }] }), /without a reason/);
assert.throws(() => checkHooks([{ class: 'x', reason: '  ' }]), /without a reason/);

console.log('✔ matcher follows ancestor chains, media blocks, tokens, hooks, and refuses what it cannot read');
