import './helpers/test-home.mjs';
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySetup } from '../dist/core/setup-assets.js';

console.log('--- Starting Gemini hooks setup tests ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-gemini-hooks-'));
const only = (name) => (n) => n === name;
const base = { command: 'nativ', hasBinary: only('nativ') };
const file = path.join(root, '.gemini', 'settings.json');

// No Gemini CLI and none named: nothing is written
applySetup(root, base);
assert.equal(fs.existsSync(file), false);

// Named: all four kinds appear, with the gemini dialect
fs.mkdirSync(path.dirname(file), { recursive: true });
const custom = { group: { matcher: 'x', hooks: [{ type: 'command', command: 'mine hook check' }] } };
fs.writeFileSync(file, JSON.stringify({
  theme: 'dark',
  hooks: { BeforeTool: [custom.group, { matcher: 'y', hooks: [{ type: 'command', command: 'lint.sh' }] }] },
}));
applySetup(root, { ...base, clis: ['gemini'] });
const first = fs.readFileSync(file, 'utf8');
const json = JSON.parse(first);
assert.equal(json.theme, 'dark');
const commands = Object.values(json.hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));
for (const kind of ['check', 'context', 'event', 'inbox']) {
  assert.ok(commands.includes(`nativ hook ${kind} --cli gemini`), kind);
}
assert.ok(json.hooks.BeforeAgent.length >= 1);
assert.ok(json.hooks.AfterTool.some((g) => g.hooks[0].command.includes('hook inbox')));
assert.equal(json.hooks.BeforeTool.length, 3);
assert.deepEqual(json.hooks.BeforeTool[0], custom.group);
assert.equal(json.hooks.BeforeTool[1].hooks[0].command, 'lint.sh');

// Re-running changes nothing
const again = applySetup(root, { ...base, clis: ['gemini'] });
assert.equal(again.changes.find((c) => c.path === '.gemini/settings.json').action, 'unchanged');
assert.equal(fs.readFileSync(file, 'utf8'), first);

// The existing file is kept up to date even when the CLI is not found
applySetup(root, base);
assert.equal(fs.readFileSync(file, 'utf8'), first);

fs.rmSync(root, { recursive: true, force: true });
console.log('Gemini hooks setup tests passed.');
