import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = path.join(repo, 'dist', 'commands', 'hook-event.js');
const { runHookEvent } = await import(pathToFileURL(mod).href);
delete process.env.NATIV_RUN_ID;

// Runs the hook in-process on a fresh project dir; returns the recorded event text.
async function record(tool, cli) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cliflag-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true }); // an in-tree project on purpose
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  const payload = {
    hook_event_name: 'PostToolUse', session_id: 's1', cwd: dir,
    tool_name: tool, tool_input: { command: 'git status' },
  };
  const stdin = Readable.from([Buffer.from(JSON.stringify(payload))]);
  Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });
  await runHookEvent(dir, cli);
  const files = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.jsonl')) files.push(p);
  });
  walk(path.join(dir, '.nativ'));
  return files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
}

const codex = await record('exec_command', 'codex');
assert.match(codex, /"name":"Bash"/);
assert.match(codex, /"program":"git"/);
const bogus = await record('exec_command', 'bogus');
assert.equal(bogus, '');
const claude = await record('Bash', undefined);
assert.match(claude, /"name":"Bash"/);
console.log('ok');

// Argv parsing without spawning.
{
  const { parseHookEventArgs } = await import(pathToFileURL(mod).href);
  assert.deepEqual(parseHookEventArgs(['/d']), { dir: '/d', cli: undefined });
  assert.deepEqual(parseHookEventArgs(['/d', '--cli', 'codex']), { dir: '/d', cli: 'codex' });
  assert.deepEqual(parseHookEventArgs(['--cli=codex', '/d']), { dir: '/d', cli: 'codex' });
  console.log('hook event argv parsing ok');
}
