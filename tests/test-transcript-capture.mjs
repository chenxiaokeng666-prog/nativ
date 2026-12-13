import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = (f) => pathToFileURL(path.join(repo, 'dist', f)).href;
const { captureToolEvent } = await import(url('core/activity/transcript-capture.js'));
const { fromDialectPayload } = await import(url('core/activity/normalize.js'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-capture-'));
const dir = path.join(root, '.nativ', 'runs', 'transcripts');
const payloads = {
  claude: { hook_event_name: 'PostToolUse', session_id: 'a1',
    cwd: root, tool_name: 'Bash', tool_input: { command: 'ls' } },
  gemini: { hook_event_name: 'AfterTool', session_id: 'b1',
    cwd: root, tool_name: 'run_shell_command', tool_input: { command: 'npm test' } },
  codex: { hook_event_name: 'PostToolUse', session_id: 'c1',
    cwd: root, tool_name: 'exec_command', tool_input: { command: 'git status' } },
};
for (const [cli, payload] of Object.entries(payloads)) {
  const event = fromDialectPayload(cli, payload, {});
  captureToolEvent(root, event);
  captureToolEvent(root, event);
}
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
assert.equal(files.length, 3);
assert.equal(fs.readdirSync(dir).length, 3, 'no scratch files left');
for (const f of files) {
  const lines = fs.readFileSync(path.join(dir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.equal(lines[0].v, 2);
  assert.equal(lines[0].kind, 'tool');
  assert.deepEqual(lines.map((l) => l.seq), [1, 2]);
}

// A failure never throws.
fs.writeFileSync(path.join(root, 'file'), '');
const event = fromDialectPayload('claude', payloads.claude, {});
captureToolEvent(path.join(root, 'file', 'nested'), event);
captureToolEvent(root, null);
fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
fs.writeFileSync(path.join(root, '.nativ', 'config.json'), '{"transcripts":false}');
captureToolEvent(root, fromDialectPayload('claude', { ...payloads.claude, session_id: 'z9' }, {}));
assert.equal(fs.readdirSync(dir).length, 3);
console.log('transcript capture ok');
