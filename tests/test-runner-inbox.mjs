import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { postMessage, listMessages } from '../dist/core/inbox.js';
import { runInboxKey, takeRunMessages } from '../dist/runner/inbox-bridge.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-runner-inbox-'));
const events = [];
const transcript = { write: (type, fields) => events.push([type, fields]) };

assert.deepEqual(takeRunMessages(root, 'r1', 1, transcript), []);
postMessage(root, runInboxKey('r1'), 'use the small fix');
postMessage(root, runInboxKey('other'), 'not for r1');

const texts = takeRunMessages(root, 'r1', 3, transcript);
assert.equal(texts.length, 1);
assert.match(texts[0], /use the small fix/);

const [message] = listMessages(root, 'run:r1');
assert.equal(message.deliveredStep, 3);
assert.equal(message.via, 'runner');
assert.equal(events.length, 1);
assert.equal(events[0][0], 'owner');
assert.equal(events[0][1].deliveredStep, 3);

assert.deepEqual(takeRunMessages(root, 'r1', 4, transcript), []);
assert.equal(listMessages(root, 'run:other')[0].deliveredAt, null);
fs.rmSync(root, { recursive: true, force: true });
console.log('runner-inbox ok');
