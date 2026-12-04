import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = (f) => pathToFileURL(path.join(repo, 'dist', f)).href;
const { fromDialectPayload } = await import(url('core/activity/normalize.js'));
const { detectDialect } = await import(url('core/hooks/dialect.js'));
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-dialect-'));
const env = {};

function run(payload) {
  return fromDialectPayload(detectDialect(payload), payload, env);
}

const gemini = run({
  hook_event_name: 'AfterTool', session_id: 's1', cwd,
  tool_name: 'run_shell_command', tool_input: { command: 'npm test' },
});
assert.equal(gemini.kind, 'tool');
assert.equal(gemini.data.name, 'Bash');
assert.equal(gemini.data.program, 'npm');

const codex = fromDialectPayload('codex', {
  hook_event_name: 'PostToolUse', session_id: 's2', cwd,
  tool_name: 'exec_command', tool_input: { command: 'git status' },
}, env);
assert.equal(codex.kind, 'tool');
assert.equal(codex.data.program, 'git');

const claude = run({
  hook_event_name: 'PostToolUse', session_id: 's3', cwd,
  tool_name: 'Bash', tool_input: { command: 'ls' },
});
assert.equal(claude.data.name, 'Bash');

assert.equal(fromDialectPayload('gemini', 'junk', env), null);
assert.equal(run({ hook_event_name: 'Nope' }), null);
console.log('hook event dialects ok');
