import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySetup } from '../dist/core/setup/setup-planner.js';
import { resolveSetupClis } from '../dist/core/setup/types.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cli-'));
const has = (root, rel) => fs.existsSync(path.join(root, rel));
const opts = { command: 'nativ', hasBinary: () => true };

assert.deepEqual(resolveSetupClis([], (b) => b === 'agy'), ['antigravity']);
assert.deepEqual(resolveSetupClis(['gemini'], () => false), ['gemini']);
assert.deepEqual(resolveSetupClis(['codex'], (b) => b === 'codex' || b === 'gemini'), ['codex', 'gemini']);
assert.deepEqual(resolveSetupClis(['gemini']), ['gemini']);
assert.throws(() => resolveSetupClis(['nope']), /Unknown --cli nope/);

const none = tmp();
applySetup(none, { ...opts, clis: [] });
for (const f of ['.gemini/settings.json', '.codex/hooks.json', '.agents/hooks.json']) assert.ok(!has(none, f), f);

const named = tmp();
applySetup(named, { ...opts, clis: resolveSetupClis(['gemini'], () => false) });
assert.ok(has(named, '.gemini/settings.json'));
assert.ok(!has(named, '.codex/hooks.json'));

const found = tmp();
applySetup(found, { ...opts, clis: resolveSetupClis([], () => true) });
for (const f of ['.gemini/settings.json', '.codex/hooks.json', '.agents/hooks.json']) assert.ok(has(found, f), f);
console.log('setup cli detection ok');
