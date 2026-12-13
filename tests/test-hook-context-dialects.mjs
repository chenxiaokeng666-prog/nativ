import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSessionContext } from '../dist/core/setup/session-context.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-ctx-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [] }));

function run(options) {
  let out = '';
  runSessionContext(root, (t) => { out += t; }, options);
  return out;
}

for (const dialect of ['claude', 'codex', 'gemini']) {
  const parsed = JSON.parse(run({ dialect }));
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(parsed.hookSpecificOutput.additionalContext, /nativ project/);
}
assert.equal(JSON.parse(run({})).hookSpecificOutput.hookEventName, 'SessionStart');
const detected = run({ payload: { hook_event_name: 'SessionStart' } });
assert.ok(JSON.parse(detected).hookSpecificOutput.additionalContext);
// An unknown CLI takes no context, so nothing is printed.
assert.equal(run({ dialect: 'other' }), '');
fs.rmSync(root, { recursive: true, force: true });
console.log('hook context dialects ok');
