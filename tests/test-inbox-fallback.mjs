import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (p) => import(new URL(`file:///${path.join(repoRoot, 'dist', p).replace(/\\/g, '/')}`));

const { postMessage, pendingMessages, listMessages } = await dist('core/inbox.js');
const { inboxAgentKey, takeInboxMessages } = await dist('mcp/tools.js');
const { createMcpServer } = await dist('mcp/server.js');

console.log('--- Inbox fallback ---');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-inbox-fb-'));
try {
  delete process.env.NATIV_RUN_ID;
  assert.equal(inboxAgentKey('agent-a'), 'agent-a');
  process.env.NATIV_RUN_ID = 'r1';
  assert.equal(inboxAgentKey('agent-a'), 'run:r1');
  delete process.env.NATIV_RUN_ID;

  postMessage(root, 'agent-a', 'please stop');
  postMessage(root, 'agent-b', 'other lane');

  const first = takeInboxMessages(root, 'agent-a', 'task-cli');
  assert.equal(first.length, 1);
  assert.match(first[0], /^Message from the owner \(sent .+\): please stop$/);
  assert.equal(takeInboxMessages(root, 'agent-a', 'task-cli').length, 0, 'prints once');
  assert.equal(pendingMessages(root, 'agent-b').length, 1, 'other lane untouched');

  const delivered = listMessages(root, 'agent-a')[0];
  assert.equal(delivered.via, 'task-cli');
  assert.ok(delivered.deliveredAt);

  postMessage(root, 'agent-a', 'second');
  assert.equal(takeInboxMessages(root, 'agent-a', 'mcp').length, 1);
  assert.equal(listMessages(root, 'agent-a')[1].via, 'mcp');

  assert.ok(createMcpServer(root), 'server builds with the inbox tool');
  console.log('PASS inbox fallback');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
