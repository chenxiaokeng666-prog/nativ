import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProgram } from '../dist/index.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cliopt-'));
const has = (root, rel) => fs.existsSync(path.join(root, rel));
const quiet = async (fn) => {
  const log = console.log;
  console.log = () => {};
  try { return await fn(); } finally { console.log = log; }
};
const parse = (...args) => quiet(() => createProgram().parseAsync(['node', 'nativ', ...args]));

for (const name of ['init', 'update']) {
  const cmd = createProgram().commands.find((c) => c.name() === name);
  assert.ok(cmd.options.some((o) => o.long === '--cli'), `${name} has --cli`);
}

const root = tmp();
await parse('init', root, '--cli', 'gemini', '--cli', 'codex');
assert.ok(has(root, '.gemini/settings.json'));
assert.ok(has(root, '.codex/hooks.json'));

const upd = tmp();
await parse('init', upd);
await parse('update', upd, '--cli', 'gemini');
assert.ok(has(upd, '.gemini/settings.json'));

const cl = tmp();
await parse('init', cl, '--cli', 'claude');
assert.ok(!has(cl, '.claude/settings.json'), 'claude is delivered by the plugin, not project files');

const bad = tmp();
await assert.rejects(parse('init', bad, '--cli', 'nope'), /Unknown --cli nope.*gemini, codex, antigravity/);
console.log('setup cli options ok');
