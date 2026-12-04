import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHookInbox } from '../dist/commands/hook-inbox.js';
import { postMessage, listMessages } from '../dist/core/inbox.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-hinbox-ag-'));
fs.mkdirSync(path.join(root, '.ai'));
delete process.env.NATIV_RUN_ID;
delete process.env.NATIV_AGENT_ID;

function run(payload) {
  let out = '';
  runHookInbox(root, { cli: 'antigravity', payload, output: (t) => { out += t; } });
  return out;
}

const pre = { hookEventName: 'PreInvocation', conversationId: 'C1', cwd: root };
assert.equal(run(pre).trim(), '{}', 'nothing waiting prints {}');

postMessage(root, 's:C1', 'hello');
const out = JSON.parse(run(pre));
const text = out.injectSteps[0].userMessage;
assert.match(text, /^Message from the owner \(sent .+\): hello$/);
assert.equal(listMessages(root, 's:C1')[0].via, 'hook');
assert.equal(run(pre).trim(), '{}', 'delivered once');

postMessage(root, 's:C1', 'late');
const stop = JSON.parse(run({ hookEventName: 'Stop', conversationId: 'C1', cwd: root }));
assert.equal(stop.decision, 'continue');
assert.match(stop.reason, /late/);
assert.equal(run({ hookEventName: 'Stop', conversationId: 'C1', cwd: root }), '');

assert.equal(run(undefined), '');
assert.equal(run('junk'), '');
fs.rmSync(root, { recursive: true, force: true });
console.log('hook inbox antigravity ok');
