import assert from 'node:assert/strict';
import { commandsScript, namedCommands } from '../src/server/studio-ui/shell/commands.ts';
import { PALETTE_COMMANDS } from '../src/modules/state/index.ts';

const PINNED = [
  ['nativ watch', 'watch live agents activity runs'],
  ['nativ runs list', 'runs list history transcripts'],
  ['nativ scorecard', 'scorecard full team totals first try'],
  ['nativ scorecard --by role', 'scorecard by role team totals'],
  ['nativ bench', 'bench benchmark speed tests'],
];

function literal(rows) {
  return '[' + rows.map(([c, w]) => `['${c}', '${w}']`).join(', ') + ']';
}

assert.deepEqual(PALETTE_COMMANDS, PINNED, 'policy rows match the pinned palette');
assert.ok(commandsScript.includes(literal(PINNED) + '\n    .forEach'), 'script embeds the rows');

const changed = PINNED.map((r, i) => (i === 2 ? [r[0], r[1] + ' x'] : r));
assert.notDeepEqual(PALETTE_COMMANDS, changed, 'a changed row is detected');
assert.ok(!commandsScript.includes(literal(changed)), 'a changed row is not in the script');
assert.throws(() => namedCommands([["nativ it's", 'x']]), /quote/, 'a quote in a row throws');
console.log('palette commands ok');
