import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';
import { checkNativeBashCommand } from '../dist/runner/native-tools.js';

const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-'));
fs.mkdirSync(path.join(proj, '.ai'));

async function hook(payload, options = {}) {
  let out = '';
  const input = Readable.from([JSON.stringify(payload)]);
  await runHookCheck(proj, { input, output: (t) => (out += t), ...options });
  return out ? JSON.parse(out) : null;
}

const storeRead = 'cmdkey /list';
for (const tool_name of ['Bash', 'PowerShell']) {
  for (const options of [{ mode: 'warn' }, { mode: 'block' }, { mode: 'block', role: 'architect' }]) {
    const out = await hook({ tool_name, tool_input: { command: storeRead }, cwd: proj, session_id: 's1' }, options);
    assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(out.hookSpecificOutput.permissionDecisionReason, /credential store/);
  }
}

const ok = await hook({ tool_name: 'Bash', tool_input: { command: 'ls src' }, cwd: proj }, { mode: 'block' });
assert.equal(ok, null);
const psOk = await hook({ tool_name: 'PowerShell', tool_input: { command: 'Get-ChildItem src' }, cwd: proj }, { mode: 'block' });
assert.equal(psOk, null, 'an ordinary PowerShell command is not denied');

const allowed = new Set(['ls', 'cmdkey', 'echo']);
assert.match(checkNativeBashCommand(storeRead, allowed), /credential store/);
assert.equal(checkNativeBashCommand('ls src', allowed), null);
console.log('hook credential guard ok');
