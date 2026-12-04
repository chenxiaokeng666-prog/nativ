import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySetup } from '../dist/core/setup-assets.js';
import { checkAntigravityHooks } from '../dist/commands/doctor.js';

console.log('--- Starting Doctor Antigravity Tests ---');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doctor-agy-'));
fs.mkdirSync(path.join(root, '.ai'));
const all = () => true;
const file = path.join(root, '.agents', 'hooks.json');
const first = () => checkAntigravityHooks(root, all)[0];

assert.deepEqual(checkAntigravityHooks(root, () => false), []);

assert.equal(first().status, 'warn');
assert.match(first().message, /nativ update --cli antigravity/);

applySetup(root, { command: 'nativ', hasBinary: all, clis: ['antigravity'] });
assert.equal(first().status, 'ok');

const json = JSON.parse(fs.readFileSync(file, 'utf8'));
const saved = JSON.stringify(json);
json.nativ.SessionStart[0].command = 'nativ hook context --cli antigravity';
fs.writeFileSync(file, JSON.stringify(json));
assert.match(first().message, /not an absolute path/);
fs.writeFileSync(file, saved);
json.nativ.enabled = false;
fs.writeFileSync(file, JSON.stringify(json));
assert.equal(first().status, 'warn');
assert.match(first().message, /switched off/);
assert.match(first().message, /nativ update --cli antigravity/);

json.nativ.enabled = true;
delete json.nativ.Stop;
fs.writeFileSync(file, JSON.stringify(json));
assert.match(first().message, /missing for Stop/);

fs.writeFileSync(file, JSON.stringify({ other: {} }));
assert.match(first().message, /entry is missing/);

fs.rmSync(root, { recursive: true, force: true });
console.log('Doctor Antigravity tests passed');
