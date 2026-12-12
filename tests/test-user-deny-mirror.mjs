for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyUserDenyMirror, planUserDenyMirror, userSettingsPath, userDenyRules,
} from '../dist/core/setup/user-settings.js';
import { buildDesiredConfig } from '../dist/core/setup/config-merger.js';

const inv = { command: 'nativ', prefixArgs: [], portable: true };
const tmpHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-home-'));
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// Same source as the project deny list.
assert.deepEqual(userDenyRules(inv), buildDesiredConfig(inv).deny);

// Path lives under the given home.
const h0 = tmpHome();
assert.ok(userSettingsPath(h0).startsWith(h0));

// Asking first: unconfirmed run plans but writes nothing.
const planned = applyUserDenyMirror(inv, { confirmed: false, home: h0 });
assert.equal(planned.written, false);
assert.ok(planned.missing.length > 0);
assert.equal(fs.existsSync(userSettingsPath(h0)), false);

// Confirmed run creates the file with every rule.
const done = applyUserDenyMirror(inv, { confirmed: true, home: h0 });
assert.equal(done.written, true);
assert.deepEqual(read(userSettingsPath(h0)).permissions.deny, userDenyRules(inv));
assert.deepEqual(fs.readdirSync(path.dirname(userSettingsPath(h0))), ['settings.json']);

// Idempotent.
const again = applyUserDenyMirror(inv, { confirmed: true, home: h0 });
assert.equal(again.written, false);
assert.equal(again.missing.length, 0);

// Merge keeps the user's rules, order and other keys.
const h1 = tmpHome();
const file1 = userSettingsPath(h1);
fs.mkdirSync(path.dirname(file1), { recursive: true });
const mine = { theme: 'dark', permissions: { allow: ['Bash(ls)'], deny: ['Bash(rm *)'] } };
fs.writeFileSync(file1, JSON.stringify(mine));
const merged = applyUserDenyMirror(inv, { confirmed: true, home: h1 });
assert.equal(merged.written, true);
const after = read(file1);
assert.equal(after.theme, 'dark');
assert.deepEqual(after.permissions.allow, ['Bash(ls)']);
assert.equal(after.permissions.deny[0], 'Bash(rm *)');
for (const rule of userDenyRules(inv)) assert.ok(after.permissions.deny.includes(rule));

// Malformed JSON: refused, untouched.
const h2 = tmpHome();
const file2 = userSettingsPath(h2);
fs.mkdirSync(path.dirname(file2), { recursive: true });
fs.writeFileSync(file2, '{ not json');
const bad = applyUserDenyMirror(inv, { confirmed: true, home: h2 });
assert.equal(bad.written, false);
assert.ok(bad.error);
assert.equal(fs.readFileSync(file2, 'utf8'), '{ not json');

// Wrong shapes: refused, untouched.
for (const text of ['[]', '{"permissions": []}']) {
  fs.writeFileSync(file2, text);
  const res = applyUserDenyMirror(inv, { confirmed: true, home: h2 });
  assert.equal(res.written, false);
  assert.ok(planUserDenyMirror(inv, h2).error);
  assert.equal(fs.readFileSync(file2, 'utf8'), text);
}

// No temp file is left behind after a write.
assert.deepEqual(fs.readdirSync(path.dirname(file1)).filter((f) => f.endsWith('.tmp')), []);

console.log('user deny mirror ok');
