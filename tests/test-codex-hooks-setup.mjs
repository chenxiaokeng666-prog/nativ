import './helpers/test-home.mjs';
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySetup } from '../dist/core/setup-assets.js';
import { listGeneratedPaths } from '../dist/core/setup/gitignore-block.js';

console.log('--- Starting Codex hooks setup tests ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-codex-hooks-'));
const base = { command: 'nativ', hasBinary: (n) => n === 'nativ' };
const file = path.join(root, '.codex', 'hooks.json');

// Not named and no file: nothing is written
applySetup(root, base);
assert.equal(fs.existsSync(file), false);

// Named: entries appear with the codex dialect, user entries stay
fs.mkdirSync(path.dirname(file), { recursive: true });
const mine = { matcher: 'y', hooks: [{ type: 'command', command: 'lint.sh' }] };
fs.writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [mine] } }));
const result = applySetup(root, { ...base, clis: ['codex'] });
assert.ok(result.warnings.some((w) => w.includes('/hooks')));
const first = fs.readFileSync(file, 'utf8');
const json = JSON.parse(first);
const commands = Object.values(json.hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));
for (const kind of ['check', 'context', 'event', 'inbox']) {
  assert.ok(commands.includes(`nativ hook ${kind} --cli codex`), kind);
}
assert.ok(!first.includes('dangerously'));
assert.equal(json.hooks.PreToolUse.length, 2);
assert.deepEqual(json.hooks.PreToolUse[0], mine);
assert.equal(json.hooks.Stop.length, 1);
assert.ok(!json.hooks.Stop[0].hooks[0].command.includes('inbox'));
assert.equal(json.hooks.PreToolUse[1].hooks[0].timeout, 10);

// Re-running changes nothing and raises no trust note
const again = applySetup(root, { ...base, clis: ['codex'] });
assert.equal(again.changes.find((c) => c.path === '.codex/hooks.json').action, 'unchanged');
assert.ok(!again.warnings.some((w) => w.includes('/hooks')));
assert.equal(fs.readFileSync(file, 'utf8'), first);

// Gitignore lists the file only when it holds nothing but nativ entries
assert.ok(!listGeneratedPaths(root).includes('/.codex/hooks.json'));
fs.writeFileSync(file, JSON.stringify({ hooks: JSON.parse(first).hooks }));
fs.writeFileSync(file, JSON.stringify({
  hooks: Object.fromEntries(Object.entries(json.hooks).map(([e, gs]) =>
    [e, gs.filter((g) => g !== undefined && g.hooks[0].command !== 'lint.sh')])),
}));
assert.ok(listGeneratedPaths(root).includes('/.codex/hooks.json'));

// A folder without git and without .ai/: no ignore block, no .nativ/, no .git/
for (const rel of ['.gitignore', '.nativ', '.git']) {
  assert.equal(fs.existsSync(path.join(root, rel)), false, `${rel} not created`);
}

fs.rmSync(root, { recursive: true, force: true });
console.log('Codex hooks setup tests passed.');
