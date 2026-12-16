import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { selectLauncher } from '../dist/runner/launchers/select.js';
import { resolveState, statePath } from '../dist/modules/state/state-paths.js';
import { ROLES } from '../dist/core/settings/schema.js';

console.log('--- Starting launcher select tests ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-select-'));
const deps = { isTrusted: () => true };
const ids = {
  'claude-cli': 'claude-cli', 'claude-api': 'claude-api', 'codex-cli': 'codex-cli',
  'openai-api': 'openai-api', 'gemini-cli': 'gemini-cli', 'gemini-api': 'gemini-api',
  'antigravity-cli': 'antigravity-cli',
};
const role = ROLES[0];
const settingsFor = (provider) => ({
  roles: Object.fromEntries(ROLES.map((r) => [r, { provider, model: 'm1', effort: null }])),
});

for (const provider of Object.keys(ids)) {
  const access = { [provider]: { state: 'connected' } };
  const sel = selectLauncher({ root, settings: settingsFor(provider), role, access, catalog: {}, deps });
  assert.equal(sel.ok, true, provider);
  assert.equal(sel.launcher.id, provider);
}

const locked = { 'claude-cli': { state: 'expired' } };
const input = { root, settings: settingsFor('claude-cli'), role, access: locked, catalog: {}, deps };
const first = selectLauncher(input);
assert.equal(first.ok, false);
assert.equal(first.code, 'LOCKED_MODEL');
selectLauncher(input);
const cards = JSON.parse(fs.readFileSync(statePath(resolveState(root), 'attention'), 'utf8')).cards;
assert.equal(cards.length, 1);
assert.equal(cards[0].kind, 'locked_model');

fs.rmSync(root, { recursive: true, force: true });
console.log('--- Launcher select tests passed ---');
