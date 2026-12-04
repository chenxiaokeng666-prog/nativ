import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySetup } from '../dist/core/setup-assets.js';
import { checkCliHooks } from '../dist/core/harness-integrity.js';

console.log('--- Starting Doctor Hooks Tests ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doctor-hooks-'));
fs.mkdirSync(path.join(root, '.ai'));
const all = () => true;
const find = (list, id) => list.find((f) => f.id === id);

// Nothing installed: every CLI is skipped without an error
const none = checkCliHooks(root, () => false);
assert.ok(none.length > 0 && none.every((f) => f.status === 'info'));
assert.ok(!find(none, 'hooks:codex-trust'));

// Binaries present but no files: warn with a fix
const bare = checkCliHooks(root, all);
assert.equal(find(bare, 'hooks:codex').status, 'warn');
assert.match(find(bare, 'hooks:codex').message, /nativ update --cli codex/);
assert.equal(
  find(bare, 'hooks:codex-trust').message,
  "Codex ignores this project's hooks until you trust it: run codex, type /hooks and choose Trust.",
);
assert.match(find(bare, 'hooks:gemini-enabled').message, /no hooks-on switch/);

// After setup every hook kind is present
applySetup(root, { command: 'nativ', hasBinary: all, clis: ['gemini', 'codex'] });
const good = checkCliHooks(root, all);
for (const cli of ['claude', 'gemini', 'codex']) assert.equal(find(good, `hooks:${cli}`).status, 'ok', cli);

// Removing the inbox hook from Codex is reported by kind
const file = path.join(root, '.codex', 'hooks.json');
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('hook inbox', 'hook other'));
const broken = find(checkCliHooks(root, all), 'hooks:codex');
assert.equal(broken.status, 'warn');
assert.match(broken.message, /missing \(inbox\)/);

fs.rmSync(root, { recursive: true, force: true });
console.log('Doctor hooks tests passed');
