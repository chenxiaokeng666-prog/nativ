import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(repo, 'bin', 'cli.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cliflag-'));
fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
const payload = {
  hook_event_name: 'PostToolUse', session_id: 's1', cwd: dir,
  tool_name: 'exec_command', tool_input: { command: 'git status' },
};
const env = { ...process.env };
delete env.NATIV_RUN_ID;
const run = (args) => spawnSync('node', [bin, 'hook', 'event', dir, ...args], {
  input: JSON.stringify(payload), env, encoding: 'utf8',
});
assert.equal(run(['--cli', 'codex']).status, 0);
const files = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) walk(p);
  else if (p.endsWith('.jsonl')) files.push(p);
});
walk(path.join(dir, '.nativ'));
const text = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
assert.match(text, /"name":"Bash"/);
assert.match(text, /"program":"git"/);
assert.equal(run(['--cli', 'bogus']).status, 0);
console.log('ok');
