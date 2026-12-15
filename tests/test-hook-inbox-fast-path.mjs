import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { postMessage } from '../dist/core/inbox.js';

// The inbox hook skips the full CLI. Its fast path swallows errors by design, so prove it still delivers.
const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-inbox-fast-'));
fs.mkdirSync(path.join(proj, '.nativ'));
fs.mkdirSync(path.join(proj, '.ai'));
fs.writeFileSync(path.join(proj, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [] }));

const payload = JSON.stringify({
  hook_event_name: 'PostToolUse', session_id: 'sess-1', cwd: proj,
  tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: {},
});
const run = (args) => spawnSync(process.execPath, [cli, 'hook', 'inbox', ...args], {
  input: payload, encoding: 'utf8', cwd: proj, timeout: 30_000,
});

try {
  postMessage(proj, 's:sess-1', 'Please stop after this file.');

  const first = run(['--cli', 'claude']);
  assert.equal(first.status, 0);
  const context = JSON.parse(first.stdout).hookSpecificOutput.additionalContext;
  assert.match(context, /Message from the owner .*Please stop after this file\./);

  // Delivered once: the next step gets nothing.
  const second = run(['--cli', 'claude']);
  assert.equal(second.status, 0);
  assert.equal(second.stdout, '');

  // The --cli=<name> form and a target folder read the same way.
  postMessage(proj, 's:sess-1', 'One more note.');
  const inline = run([proj, '--cli=claude']);
  assert.match(JSON.parse(inline.stdout).hookSpecificOutput.additionalContext, /One more note\./);

  // A broken payload is allowed silently, never an error.
  const broken = spawnSync(process.execPath, [cli, 'hook', 'inbox', '--cli', 'claude'], {
    input: '{not json', encoding: 'utf8', cwd: proj, timeout: 30_000,
  });
  assert.equal(broken.status, 0);
  assert.equal(broken.stdout, '');
} finally {
  fs.rmSync(proj, { recursive: true, force: true });
}

console.log('hook inbox fast path: ok');
