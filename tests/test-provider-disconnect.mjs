import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { disconnect } from '../dist/providers/connect.js';

const KEY = 'fake-key-value-12345';
const spawn = async () => ({ code: 0, stdout: '{}', stderr: '', timedOut: false });

// Fake store: a map with the delete and lookup functions disconnect takes.
function fakeStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  const deleteKey = (provider) => map.delete(provider);
  const keySource = (provider) => (map.has(provider) ? 'system credential store' : null);
  return { map, deleteKey, keySource };
}

function deps(store, extra = {}) {
  const { deleteKey, keySource } = store;
  return { spawn, hasBinary: () => true, env: {}, refuse: () => false, deleteKey, keySource, ...extra };
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-disconnect-'));

const s1 = fakeStore({ 'openai-api': KEY });
const refused = await disconnect(root, 'openai-api', deps(s1, { refuse: () => true }));
assert.equal(refused.code, 'REFUSED');
assert.equal(s1.map.size, 1);

const removed = await disconnect(root, 'openai-api', deps(s1));
assert.equal(removed.ok, true);
assert.equal(removed.removed, true);
assert.equal(removed.access.state, 'signed-out');
assert.equal(s1.map.size, 0);

const nothing = await disconnect(root, 'openai-api', deps(s1));
assert.equal(nothing.ok, true);
assert.equal(nothing.removed, false);
assert.notEqual(nothing.message, removed.message);

const s2 = fakeStore({ 'claude-api': KEY });
const env = await disconnect(root, 'claude-api', deps(s2, { env: { NATIV_ANTHROPIC_API_KEY: KEY } }));
assert.equal(env.code, 'KEY_FROM_ENVIRONMENT');
assert.equal(env.message, 'Set by NATIV_ANTHROPIC_API_KEY; unset it to disconnect.');
assert.equal(s2.map.size, 1);

const cli = await disconnect(root, 'claude-cli', deps(s2));
assert.equal(cli.code, 'LOGIN_UNSUPPORTED');

const broken = fakeStore();
const unavailable = await disconnect(root, 'gemini-api', deps(broken, {
  deleteKey: () => { throw Object.assign(new Error('x'), { code: 'CREDENTIAL_STORE_UNAVAILABLE' }); },
}));
assert.equal(unavailable.code, 'CREDENTIAL_STORE_UNAVAILABLE');

for (const r of [refused, removed, nothing, env, cli, unavailable]) {
  assert.ok(!JSON.stringify(r).includes(KEY));
}
fs.rmSync(root, { recursive: true, force: true });
console.log('provider disconnect: ok');
