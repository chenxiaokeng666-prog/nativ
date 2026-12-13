import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { postMessage, markDelivered } from '../dist/core/inbox.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-owner-ev-'));
fs.mkdirSync(path.join(root, '.ai'));

function events() {
  const dir = path.join(root, '.nativ', 'events');
  const lines = fs.readdirSync(dir).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n'));
  return lines.filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.kind === 'owner');
}

for (const via of ['hook', 'mcp', 'task-cli']) {
  const m = postMessage(root, 's:S1', `secret ${via}`);
  markDelivered(root, 's:S1', m.id, 3, via);
  markDelivered(root, 's:S1', m.id, 4, via);
  const ev = events().filter((e) => e.data.messageId === m.id);
  assert.equal(ev.length, 1, `one event for ${via}`);
  assert.equal(ev[0].lane.id, 's:S1');
  assert.equal(ev[0].data.via, via);
  assert.equal(ev[0].data.step, 3);
  assert.ok(!JSON.stringify(ev[0]).includes('secret'), 'text not copied');
}
console.log('ok');
