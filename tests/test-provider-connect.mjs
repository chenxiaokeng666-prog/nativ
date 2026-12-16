import './helpers/test-home.mjs';
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveState, statePath } from '../dist/modules/state/state-paths.js';
import { connect } from '../dist/providers/connect.js';

const KEY = 'fake-key-value-12345';
const OLD = 'old-fake-key-999';
const spawn = async () => ({ code: 0, stdout: '{"loggedIn":true} CLI-OUT', stderr: '', timedOut: false });

// Fake store: a map plus the save and lookup functions the connect code takes.
function fakeStore(initial = {}) {
  const map = new Map(Object.entries(initial));
  const saveKey = (provider, value) => {
    const previous = map.has(provider) ? map.get(provider) : null;
    map.set(provider, value);
    return { undo: () => (previous === null ? map.delete(provider) : map.set(provider, previous)) };
  };
  const keySource = (provider) => (map.has(provider) ? 'system credential store' : null);
  return { map, saveKey, keySource };
}

function deps(store, extra = {}) {
  const { saveKey, keySource } = store;
  const refuse = () => false;
  return { spawn, hasBinary: () => true, env: {}, refuse, saveKey, keySource, ...extra };
}

function storeError(code) {
  const err = new Error('fixed');
  err.code = code;
  return err;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-connect-'));

const s1 = fakeStore();
const refused = await connect(root, 'openai-api', { apiKey: KEY }, deps(s1, { refuse: () => true }));
assert.equal(refused.state, 'failed');
assert.equal(s1.map.size, 0);

const ok = await connect(root, 'openai-api', { apiKey: KEY }, deps(s1));
assert.equal(ok.state, 'connected');
assert.equal(ok.access.state, 'connected');
assert.equal(s1.map.get('openai-api'), KEY);
assert.ok(Array.isArray(ok.models));
assert.ok(!JSON.stringify(ok).includes(KEY));
assert.ok(!fs.existsSync(path.join(root, '.env')));

const noKey = await connect(root, 'claude-api', {}, deps(fakeStore()));
assert.equal(noKey.state, 'failed');
assert.deepEqual(noKey.models, []);

const cli = await connect(root, 'claude-cli', {}, deps(fakeStore()));
assert.equal(cli.state, 'connected');
assert.ok(!JSON.stringify(cli).includes('CLI-OUT'));

// Store unavailable: failed with the reason and the variable, no plain file.
const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-connect-down-'));
const down = deps(fakeStore(), {
  saveKey: () => {
    throw storeError('CREDENTIAL_STORE_UNAVAILABLE');
  },
});
const unavailable = await connect(root2, 'openai-api', { apiKey: KEY }, down);
assert.equal(unavailable.state, 'failed');
assert.match(unavailable.reason, /CREDENTIAL_STORE_UNAVAILABLE/);
assert.match(unavailable.reason, /NATIV_OPENAI_API_KEY/);
assert.ok(!JSON.stringify(unavailable).includes(KEY));
assert.deepEqual(fs.readdirSync(root2), []);

const invalid = deps(fakeStore(), {
  saveKey: () => {
    throw storeError('CREDENTIAL_STORE_INVALID');
  },
});
const bad = await connect(root2, 'gemini-api', { apiKey: 'bad value' }, invalid);
assert.equal(bad.state, 'failed');
assert.match(bad.reason, /CREDENTIAL_STORE_INVALID/);
assert.ok(!JSON.stringify(bad).includes('bad value'));

// Failed connect restores the previous stored key and the cache.
const root3 = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-connect-fail-'));
fs.mkdirSync(path.join(root3, '.ai'));
const cacheFile = statePath(resolveState(root3), 'providerState');
fs.mkdirSync(path.dirname(cacheFile));
fs.writeFileSync(cacheFile, '{"keep":true}');
const s3 = fakeStore({ 'openai-api': OLD });
const never = () => null;
const failed = await connect(root3, 'openai-api', { apiKey: KEY }, deps(s3, { keySource: never }));
assert.equal(failed.state, 'failed');
assert.equal(s3.map.get('openai-api'), OLD);
assert.equal(fs.readFileSync(cacheFile, 'utf8'), '{"keep":true}');
assert.ok(!JSON.stringify(failed).includes(KEY) && !JSON.stringify(failed).includes(OLD));
assert.ok(!fs.existsSync(path.join(root3, '.env')));

fs.rmSync(cacheFile);
const s4 = fakeStore();
await connect(root3, 'openai-api', { apiKey: KEY }, deps(s4, { keySource: never }));
assert.equal(s4.map.size, 0);
assert.ok(!fs.existsSync(cacheFile));
// A check that throws after the save puts the previous key and the cache back.
const root5 = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-connect-throw-'));
fs.mkdirSync(path.join(root5, '.ai'));
const cache5 = statePath(resolveState(root5), 'providerState');
fs.mkdirSync(path.dirname(cache5));
fs.writeFileSync(cache5, '{"keep":true}');
const s5 = fakeStore({ 'openai-api': OLD });
const boom = () => {
  fs.writeFileSync(cache5, '{"half":true}');
  throw new Error(`lookup failed ${KEY} ${OLD}`);
};
const crashed = await connect(root5, 'openai-api', { apiKey: KEY }, deps(s5, { keySource: boom }));
assert.equal(crashed.state, 'failed');
assert.ok(crashed.reason);
assert.equal(s5.map.get('openai-api'), OLD);
assert.equal(fs.readFileSync(cache5, 'utf8'), '{"keep":true}');
const text5 = JSON.stringify(crashed);
assert.ok(!text5.includes(KEY) && !text5.includes(OLD) && !text5.includes('lookup failed'));

// An undo that throws still restores the cache and says the key may not be back.
const s6 = fakeStore({ 'openai-api': OLD });
const brokenUndo = (provider, value) => {
  s6.saveKey(provider, value);
  return {
    undo: () => {
      throw new Error(`undo failed ${KEY}`);
    },
  };
};
const noUndo = await connect(root5, 'openai-api', { apiKey: KEY }, deps(s6, { saveKey: brokenUndo, keySource: boom }));
assert.equal(noUndo.state, 'failed');
assert.match(noUndo.reason, /may not be back/);
assert.equal(fs.readFileSync(cache5, 'utf8'), '{"keep":true}');
const text6 = JSON.stringify(noUndo);
assert.ok(!text6.includes(KEY) && !text6.includes('undo failed'));

// Same when the check simply reports not connected.
const s7 = fakeStore({ 'openai-api': OLD });
const noUndo2 = await connect(root5, 'openai-api', { apiKey: KEY }, deps(s7, { saveKey: (p, v) => {
  s7.saveKey(p, v);
  return { undo: () => { throw new Error('x'); } };
}, keySource: never }));
assert.equal(noUndo2.state, 'failed');
assert.match(noUndo2.reason, /may not be back/);

// The cache snapshot and restore pair, with and without an existing file.
const { snapshotAccessCache, restoreAccessCache } = await import('../dist/providers/access.js');
const root7 = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-connect-snap-'));
fs.mkdirSync(path.join(root7, '.ai'));
const cache7 = statePath(resolveState(root7), 'providerState');
assert.equal(snapshotAccessCache(root7), null);
restoreAccessCache(root7, null);
assert.ok(!fs.existsSync(cache7));
fs.mkdirSync(path.dirname(cache7));
fs.writeFileSync(cache7, '{"keep":true}');
const snap7 = snapshotAccessCache(root7);
fs.writeFileSync(cache7, '{"changed":true}');
restoreAccessCache(root7, snap7);
assert.equal(fs.readFileSync(cache7, 'utf8'), '{"keep":true}');
restoreAccessCache(root7, null);
assert.ok(!fs.existsSync(cache7));
fs.rmSync(path.dirname(cache7), { recursive: true });
restoreAccessCache(root7, Buffer.from('{"a":1}'));
assert.equal(fs.readFileSync(cache7, 'utf8'), '{"a":1}');
console.log('provider connect ok');
