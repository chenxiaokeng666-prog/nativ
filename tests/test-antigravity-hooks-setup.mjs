import './helpers/test-home.mjs';
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySetup } from '../dist/core/setup-assets.js';
import { listGeneratedPaths } from '../dist/core/setup/gitignore-block.js';

console.log('--- Starting Antigravity hooks setup tests ---');

const firstToken = (c) => (c.startsWith('"') ? c.slice(1, c.indexOf('"', 1)) : c.split(' ')[0]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-ag-hooks-'));
const base = { command: 'nativ', hasBinary: (n) => n === 'nativ' };
const file = path.join(root, '.agents', 'hooks.json');

// Not named and no file: nothing is written
applySetup(root, base);
assert.equal(fs.existsSync(file), false);

// Named: the nativ key appears, other keys stay
fs.mkdirSync(path.dirname(file), { recursive: true });
const mine = { Stop: [{ type: 'command', command: 'lint.sh' }] };
fs.writeFileSync(file, JSON.stringify({ mine }));
applySetup(root, { ...base, clis: ['antigravity'] });
const first = fs.readFileSync(file, 'utf8');
const json = JSON.parse(first);
assert.deepEqual(json.mine, mine);
const entry = json.nativ;
assert.ok(path.isAbsolute(firstToken(entry.SessionStart[0].command)));
assert.ok(entry.SessionStart[0].command.endsWith(' hook context --cli antigravity'));
assert.ok(path.isAbsolute(firstToken(entry.PreToolUse[0].hooks[0].command)));
assert.ok(entry.PreToolUse[0].hooks[0].command.endsWith(' hook check --cli antigravity'));
for (const tool of ['run_command', 'write_file', 'write_to_file', 'replace_file_content',
  'multi_replace_file_content']) {
  assert.ok(entry.PreToolUse[0].matcher.split('|').includes(tool), tool);
}
assert.ok(path.isAbsolute(firstToken(entry.PostToolUse[0].hooks[0].command)));
assert.ok(entry.PostToolUse[0].hooks[0].command.endsWith(' hook event --cli antigravity'));
assert.ok(path.isAbsolute(firstToken(entry.PreInvocation[0].command)));
assert.ok(entry.PreInvocation[0].command.endsWith(' hook inbox --cli antigravity'));
assert.equal(entry.Stop.length, 2);
assert.equal(entry.Stop[0].timeout, 10);

// Re-running changes nothing
const again = applySetup(root, { ...base, clis: ['antigravity'] });
assert.equal(again.changes.find((c) => c.path === '.agents/hooks.json').action, 'unchanged');
assert.equal(fs.readFileSync(file, 'utf8'), first);

// Gitignore lists the file only when it holds nothing but the nativ key
assert.ok(!listGeneratedPaths(root).includes('/.agents/hooks.json'));
fs.writeFileSync(file, JSON.stringify({ nativ: json.nativ }));
assert.ok(listGeneratedPaths(root).includes('/.agents/hooks.json'));

// A folder without git and without .ai/: no ignore block, no .nativ/, no .git/
for (const rel of ['.gitignore', '.nativ', '.git']) {
  assert.equal(fs.existsSync(path.join(root, rel)), false, `${rel} not created`);
}

fs.rmSync(root, { recursive: true, force: true });
console.log('Antigravity hooks setup tests passed.');
