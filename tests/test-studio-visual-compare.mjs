// Unit test for the canvas check comparison: small element lists, no browser.
import assert from 'node:assert/strict';
import { compareItems, applyAllow, AllowError, validateAllow }
  from '../scripts/studio-visual/compare.mjs';

const item = (over = {}) => ({ text: 'Run queue', fontFamily: 'Inter, sans-serif', fontSize: 14,
  fontWeight: '500', letterSpacing: 0, color: 'rgb(255, 255, 255)',
  background: 'rgb(10, 10, 10)', border: [[0, 'none', 'rgb(0, 0, 0)']],
  radius: [8, 8, 8, 8], padding: [4, 8, 4, 8], x: 10, y: 20, w: 100, h: 30, boxId: 1, ...over });
const rows = [{ section: 'bento-placement', name: 'Theme' }];
const props = (d) => d.map((x) => x.property);

assert.deepEqual(compareItems([item()], [item()]), [], 'equal');
assert.deepEqual(props(compareItems([item()], [item({ fontSize: 16 })])), ['fontSize'], 'size');
const color = compareItems([item()], [item({ color: 'rgb(200, 0, 0)' })]);
assert.deepEqual(props(color), ['color'], 'color');
assert.match(color[0].line, /Run queue/);
assert.deepEqual(props(compareItems([item()], [])), ['missing'], 'missing text');
assert.deepEqual(props(compareItems([item()], [item({ x: 30 })])), ['x'], 'moved box');
assert.deepEqual(compareItems([item()], [item({ x: 13 })]), [], 'within tolerance');
assert.deepEqual(props(compareItems([], [item()])), ['extra'], 'extra text');

const panel = (over = {}) => item({ text: 'panel main', panel: true, h: 1301, ...over });
assert.deepEqual(compareItems([panel()], [panel({ h: 900 })]), [], 'panel height ignored');
assert.deepEqual(props(compareItems([panel()], [panel({ w: 300 })])), ['w'], 'panel width');
assert.deepEqual(props(compareItems([panel()], [panel({ x: 40 })])), ['x'], 'panel position');
assert.deepEqual(props(compareItems([item()], [item({ h: 60 })])), ['h'], 'other box height');
const wideRow = compareItems([panel(), item({ boxId: 2 })], [panel({ h: 600 }), item({ boxId: 2, w: 150 })]);
assert.deepEqual(props(wideRow), ['w'], 'panel height skipped, inner box width still compared');
assert.deepEqual(props(compareItems([item({ panel: false })], [item({ panel: false, h: 90 })])), ['h'],
  'a box that is not the panel keeps its height check');

const diffs =compareItems([item()], [item({ x: 30 })]);
const entry = { text: 'Run queue', property: 'x', reason: '#bento-placement Theme: moved' };
assert.deepEqual(applyAllow(diffs, [entry], rows, 1440), [], 'allowed');
assert.throws(() => applyAllow([], [entry], rows, 1440), AllowError, 'stale entry');
assert.throws(() => validateAllow([{ ...entry, text: '*' }], rows), AllowError, 'wildcard');
assert.throws(() => validateAllow([{ ...entry, reason: '#bento-placement Nope' }], rows),
  AllowError, 'unknown row');
const ph = (text) => item({ text });
assert.deepEqual(compareItems([ph('[$]')], [ph('$18.40')]), [], 'single amount');
assert.deepEqual(compareItems([ph('[$]')], [ph('$1,204.50')]), [], 'thousands commas');
const sentence = 'would save about [$] a milestone.';
assert.deepEqual(compareItems([ph(sentence)], [ph('would save about $3 a milestone.')]), [],
  'in a sentence');
assert.deepEqual(props(compareItems([ph(sentence)], [ph('would save about lots a milestone.')])),
  ['missing', 'extra'], 'sentence text must match');
const styled = compareItems([ph('[$]')], [item({ text: '$18.40', fontSize: 16 })]);
assert.deepEqual(props(styled), ['fontSize'], 'style still checked');
assert.equal(styled[0].text, '[$]', 'allow uses canvas text');
assert.match(styled[0].line, /^"\[\$\]" \(as "\$18\.40"\) fontSize/, 'report names the pair');
assert.deepEqual(props(compareItems([ph('[$]')], [])), ['missing'], 'unpaired placeholder');
assert.deepEqual(props(compareItems([], [ph('$18.40')])), ['extra'], 'leftover amount');
const two = compareItems([ph('[$]'), ph('[$]')], [ph('$1.00')]);
assert.deepEqual(props(two), ['missing'], 'second placeholder unpaired');
assert.deepEqual(props(compareItems([ph('[0]')], [ph('4')])), ['missing', 'extra'], 'literal [0]');
assert.deepEqual(compareItems([ph('[n]')], [ph('[n]')]), [], 'equal [n]');
const named = compareItems([ph('[$ total]')], [ph('$5.10')]);
assert.deepEqual(named, [], 'named placeholder pairs');
assert.deepEqual(compareItems([ph('[$ total]')], [ph('$1,204.50')]), [], 'named thousands');
assert.deepEqual(compareItems([ph('[$ total] · Thursday highest')],
  [ph('$5.10 · Thursday highest')]), [], 'named in a sentence');
const namedStyled = compareItems([ph('[$ total]')], [item({ text: '$5.10', fontSize: 16 })]);
assert.equal(namedStyled[0].text, '[$ total]', 'allow uses named canvas text');
assert.match(namedStyled[0].line, /^"\[\$ total\]" \(as "\$5\.10"\) fontSize/, 'named report');
assert.deepEqual(props(compareItems([ph('[$ total]')], [])), ['missing'], 'named unpaired');
assert.deepEqual(props(compareItems([], [ph('$5.10')])), ['extra'], 'named leftover amount');
assert.deepEqual(props(compareItems([ph('[$ 2x]')], [ph('$5.10')])), ['missing', 'extra'],
  'literal [$ 2x]');
assert.deepEqual(compareItems([ph('[$ 2x]')], [ph('[$ 2x]')]), [], 'equal [$ 2x]');
assert.deepEqual(props(compareItems([ph('[$]x]')], [ph('$5.10')])), ['missing', 'extra'],
  'literal [$]x]');
const found = '[n] models found · thinking budget supported';
const foundTwo = '2 models found · thinking budget supported';
assert.deepEqual(compareItems([ph(found)], [ph(foundTwo)]), [], 'count pairs');
assert.deepEqual(compareItems([ph('[n] runs')], [ph('1,204 runs')]), [], 'count thousands');
assert.deepEqual(props(compareItems([ph('[n] runs')], [ph('2.5 runs')])), ['missing', 'extra'],
  'decimal does not pair');
assert.deepEqual(props(compareItems([ph('[n] runs')], [ph('-2 runs')])), ['missing', 'extra'],
  'negative does not pair');
assert.deepEqual(compareItems([ph('[0] runs')], [ph('[0] runs')]), [], 'equal [0]');
const countStyled = compareItems([ph('[n]')], [item({ text: '2', fontSize: 16 })]);
assert.deepEqual(props(countStyled), ['fontSize'], 'count pair keeps style checks');
assert.equal(countStyled[0].text, '[n]', 'allow uses count canvas text');
assert.match(countStyled[0].line, /^"\[n\]" \(as "2"\) fontSize/, 'count report');
assert.deepEqual(props(compareItems([ph('[n]')], [])), ['missing'], 'count unpaired');
const { studioSeedScript } = await import('../scripts/studio-visual.mjs');
assert.match(studioSeedScript('tasks-flow'), /nativ-studio:tasks-tab', "flow"/, 'flow seed');
assert.match(studioSeedScript('tasks-worktrees'), /tasks-tab', "worktrees"/, 'worktrees seed');
assert.equal(studioSeedScript('home'), null, 'other screens unseeded');
assert.equal(studioSeedScript('tasks'), null, 'board unseeded');
console.log('studio visual compare: ok');
