import './helpers/test-home.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (p) => import(new URL(`file:///${path.join(repoRoot, 'dist', p).replace(/\\/g, '/')}`));

const { postMessage, pendingMessages, listMessages } = await dist('core/inbox.js');
const { inboxAgentKey, takeInboxMessages } = await dist('mcp/tools.js');
const { resolveState, statePath } = await dist('modules/state/state-paths.js');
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

  postMessage(root, 's:sess1/a:agent-c', 'lane msg');
  const lane = takeInboxMessages(root, 'agent-c', 'mcp');
  assert.equal(lane.length, 1, 'lane inbox read');
  assert.equal(takeInboxMessages(root, 'agent-c', 'mcp').length, 0, 'not twice');
  assert.equal(listMessages(root, 's:sess1/a:agent-c')[0].via, 'mcp');
  postMessage(root, 'run:r9', 'run msg');
  assert.equal(takeInboxMessages(root, 'run:r9', 'mcp').length, 1);

  postMessage(root, 's:S1/a:foo_a_bar', 'for foo_a_bar');
  assert.equal(takeInboxMessages(root, 'bar', 'mcp').length, 0, 'suffix is not a match');
  postMessage(root, 's:S1/a:bar', 'for bar');
  assert.equal(takeInboxMessages(root, 'bar', 'mcp').length, 1, 'exact lane read');
  assert.equal(pendingMessages(root, 's:S1/a:foo_a_bar').length, 1, 'other lane untouched');
  postMessage(root, 's:S2/a:x y', 'one');
  postMessage(root, 's:S2/a:x_y', 'two');
  assert.equal(listMessages(root, 's:S2/a:x y').length, 1, 'colliding names stay apart');
  assert.equal(listMessages(root, 's:S2/a:x_y')[0].text, 'two');

  const inboxDir = statePath(resolveState(root), 'inboxDir');
  const plain = JSON.stringify([{ id: 'x', at: 'a', from: 'owner', text: 'old', deliveredAt: null }]);
  fs.writeFileSync(path.join(inboxDir, 'agent-old.json'), plain);
  fs.writeFileSync(path.join(inboxDir, 's_S9_a_old.json'), plain);
  fs.writeFileSync(path.join(inboxDir, 'junk.json'), '{not json');
  fs.writeFileSync(path.join(inboxDir, 'shape.json'), '{"key":5}');
  assert.equal(listMessages(root, 'agent-old').length, 0, 'plain-array file ignored');
  assert.equal(takeInboxMessages(root, 'old', 'mcp').length, 0, 'plain lane file ignored');
  postMessage(root, 'agent-old', 'new');
  assert.equal(pendingMessages(root, 'agent-old').length, 1, 'new file beside the old one');
  assert.equal(fs.readFileSync(path.join(inboxDir, 'agent-old.json'), 'utf8'), plain, 'not rewritten');
  postMessage(root, 's:S9/a:ok', 'still delivered');
  assert.equal(takeInboxMessages(root, 'ok', 'mcp').length, 1, 'junk files do not break delivery');

  postMessage(root, 'agent-z', 'keep me');
  const zName = fs.readdirSync(inboxDir).find((n) => n.startsWith('agent-z-') && n.endsWith('.json'));
  const zFile = path.join(inboxDir, zName);
  fs.writeFileSync(zFile, '{not json');
  assert.throws(() => postMessage(root, 'agent-z', 'lost?'), /agent-z-/, 'bad file blocks post');
  assert.equal(fs.readFileSync(zFile, 'utf8'), '{not json', 'bad file left byte-identical');
  assert.ok(!fs.existsSync(zFile + '.lock'), 'lock released on error');
  assert.equal(listMessages(root, 'agent-z').length, 0, 'read path still skips it');

  assert.ok(createMcpServer(root), 'server builds with the inbox tool');
  console.log('PASS inbox fallback');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
