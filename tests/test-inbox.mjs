import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listMessages, markDelivered, pendingMessages, postMessage } from '../dist/core/inbox.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-'));
const key = 's:abc/a:one';

assert.throws(() => postMessage(root, key, 'x'.repeat(2001)), /2000/);
assert.throws(() => postMessage(root, key, '  '), /empty/);
postMessage(root, key, 'x'.repeat(2000));
assert.equal(pendingMessages(root, key).length, 1);

const m = postMessage(root, key, 'hello');
markDelivered(root, key, m.id, 4, 'hook');
const done = listMessages(root, key).find((x) => x.id === m.id);
assert.equal(done.deliveredStep, 4);
assert.equal(done.via, 'hook');
assert.ok(done.deliveredAt);
assert.equal(pendingMessages(root, key).length, 1);
assert.throws(() => markDelivered(root, key, 'nope', 1, 'mcp'), /No inbox message/);

const other = 'run:r1';
await Promise.all(Array.from({ length: 20 }, (_, i) => Promise.resolve().then(() => postMessage(root, other, `m${i}`))));
assert.equal(listMessages(root, other).length, 20);
assert.deepEqual(pendingMessages(root, 'run:none'), []);
console.log('inbox ok');
