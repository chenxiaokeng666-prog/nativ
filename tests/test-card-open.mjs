import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { runCardOpen } from '../dist/commands/card.js';
import { mintGrant } from '../dist/core/grants.js';
import { CRITICAL_ITEMS } from '../dist/modules/state/index.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'card-open-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
const key = () => 'k';
const grantDir = path.join(root, '.nativ', 'grants');
const sent = [];
const notify = async (_root, input) => { sent.push(input); return { sent: true, errors: [] }; };
const args = (item, reason) => `--item ${item} --reason ${reason}`;
const mint = (a) => mintGrant({
  dir: grantDir, verb: 'card open', args: a, keyProvider: key, caller: 'pm', sessionId: 's',
});
const run = (item, reason, a) => runCardOpen(
  { item, reason, dir: root }, { keyProvider: key, args: a, notify },
);
const cardsFile = () => JSON.parse(fs.readFileSync(path.join(root, '.ai', 'cards.json'), 'utf8'));

// no grant refuses
assert.equal(await run(6, 'ship', args(6, 'ship')), null, 'no grant refuses');
assert.equal(fs.existsSync(path.join(root, '.ai', 'cards.json')), false);

// item required
mint(args(undefined, 'x'));
assert.equal(await run(undefined, 'x', args(undefined, 'x')), null, 'item required');
for (const bad of [0, 10, 1.5]) {
  mint(args(bad, 'x'));
  assert.equal(await run(bad, 'x', args(bad, 'x')), null, `item ${bad} refused`);
}

// reason length
const long = 'a'.repeat(301);
mint(args(2, long));
assert.equal(await run(2, long, args(2, long)), null, 'reason length');
assert.equal(sent.length, 0);

// card stored and owner notified
mint(args(6, 'ship'));
const card = await run(6, 'ship', args(6, 'ship'));
assert.ok(card, 'card stored and owner notified');
assert.equal(card.item, 6);
assert.equal(card.itemText, CRITICAL_ITEMS[5]);
assert.equal(cardsFile().cards.length, 1);
assert.equal(sent.length, 1);
assert.equal(sent[0].event, 'human_decision');

fs.rmSync(root, { recursive: true, force: true });
console.log('card open ok');
