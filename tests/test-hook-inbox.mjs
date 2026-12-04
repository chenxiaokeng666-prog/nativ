import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHookInbox } from '../dist/commands/hook-inbox.js';
import { postMessage, listMessages } from '../dist/core/inbox.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-hinbox-'));
fs.mkdirSync(path.join(root, '.ai'));
delete process.env.NATIV_RUN_ID;
delete process.env.NATIV_AGENT_ID;

function run(cli, payload) {
  let out = '';
  runHookInbox(root, { cli, payload, output: (t) => { out += t; } });
  return out;
}

const claude = { hook_event_name: 'PostToolUse', session_id: 'S1', cwd: root };
assert.equal(run('claude', claude), '', 'nothing pending prints nothing');

postMessage(root, 's:S1', 'hello');
const out = JSON.parse(run('claude', claude));
assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
assert.match(out.hookSpecificOutput.additionalContext, /^Message from the owner \(sent .+\): hello$/);
const [msg] = listMessages(root, 's:S1');
assert.equal(msg.via, 'hook');
assert.equal(msg.deliveredStep, 0);
assert.equal(run('claude', claude), '', 'delivered once');

postMessage(root, 's:S1/a:A2', 'to sub');
assert.match(run('claude', { ...claude, agent_id: 'A2' }), /to sub/);

postMessage(root, 's:G1', 'gem');
const gemPayload = { hook_event_name: 'BeforeAgent', session_id: 'G1', cwd: root };
const gem = JSON.parse(run('gemini', gemPayload));
assert.equal(gem.hookSpecificOutput.hookEventName, 'BeforeAgent');

// An event that takes no context prints nothing and leaves the message pending.
postMessage(root, 's:C1', 'later');
assert.equal(run('claude', { hook_event_name: 'Stop', session_id: 'C1', cwd: root }), '');
assert.equal(listMessages(root, 's:C1')[0].deliveredAt, null);

// Broken payloads fail open.
assert.equal(run('claude', undefined), '');
assert.equal(run('claude', 'junk'), '');
fs.rmSync(root, { recursive: true, force: true });
console.log('hook inbox ok');
