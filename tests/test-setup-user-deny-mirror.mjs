import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { offerUserDenyMirror } from '../dist/commands/init.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-mirror-'));
const settingsOf = (home) => path.join(home, '.claude', 'settings.json');
const base = { detectBinary: () => true };

function ask(answer) {
  const calls = [];
  const fn = async (q) => { calls.push(q); return answer; };
  return { fn, calls };
}

async function quietly(fn) {
  const out = [];
  const err = [];
  const log = console.log;
  const error = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  try { await fn(); } finally { console.log = log; console.error = error; }
  return { out: out.join('\n'), err: err.join('\n') };
}

// Yes adds the rules, and the plan was shown first.
const yesHome = tmp();
const yes = ask('yes');
const shown = await quietly(() =>
  offerUserDenyMirror({ ...base, interactive: true, askYesNo: yes.fn, home: yesHome }));
assert.equal(yes.calls.length, 1);
assert.match(shown.out, /deny rules/);
const written = JSON.parse(fs.readFileSync(settingsOf(yesHome), 'utf8'));
assert.ok(written.permissions.deny.length > 0, 'deny rules added');

// No, and anything other than an exact yes, change nothing.
for (const answer of ['no', '', 'y', 'yes please']) {
  const home = tmp();
  await quietly(() =>
    offerUserDenyMirror({ ...base, interactive: true, askYesNo: ask(answer).fn, home }));
  assert.equal(fs.existsSync(settingsOf(home)), false, `"${answer}" writes nothing`);
}

// Non-interactive never asks and never writes.
const quietHome = tmp();
const never = ask('yes');
const silent = await quietly(() =>
  offerUserDenyMirror({ ...base, interactive: false, askYesNo: never.fn, home: quietHome }));
assert.equal(never.calls.length, 0);
assert.equal(fs.existsSync(path.join(quietHome, '.claude')), false);
assert.equal(silent.out + silent.err, '');

// A malformed settings file is refused, left unchanged, with a clear message.
const badHome = tmp();
fs.mkdirSync(path.dirname(settingsOf(badHome)), { recursive: true });
fs.writeFileSync(settingsOf(badHome), '{ not json');
const bad = ask('yes');
const refused = await quietly(() =>
  offerUserDenyMirror({ ...base, interactive: true, askYesNo: bad.fn, home: badHome }));
assert.equal(bad.calls.length, 0, 'no question for a refused file');
assert.equal(fs.readFileSync(settingsOf(badHome), 'utf8'), '{ not json');
assert.match(refused.err, /not valid JSON.*left untouched/);

console.log('setup user deny mirror ok');
