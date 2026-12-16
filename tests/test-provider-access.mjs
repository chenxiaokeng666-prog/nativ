import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAccess } from '../dist/providers/access.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-access-'));
fs.mkdirSync(path.join(root, '.ai'));
let t = 1_000_000;
const base = { now: () => t, env: {}, keySource: () => null, hasBinary: () => true };
const run = (stdout, code = 0) => ({ code, stdout, stderr: '', timedOut: false });
const check = (id, deps) => checkAccess(root, id, { ...base, ...deps });
const later = () => { t += 120_000; };
const claude = (loggedIn, offset) => JSON.stringify({
  loggedIn, loginExpiresAt: new Date(t + offset).toISOString(),
});

let r = await check('claude-cli', { spawn: async () => run(claude(true, 86400000)) });
assert.equal(r.state, 'connected');
assert.equal(r.via, 'subscription');
assert.ok(r.expiresAt);
later();
r = await check('claude-cli', { spawn: async () => run(claude(true, -1000)) });
assert.equal(r.state, 'expired');
later();
r = await check('claude-cli', { spawn: async () => run('{"loggedIn":false}', 1) });
assert.equal(r.state, 'signed-out');
later();
r = await check('claude-cli', { hasBinary: () => false, spawn: async () => run('') });
assert.equal(r.state, 'not-installed');
later();
r = await check('codex-cli', { spawn: async () => run('', 1) });
assert.equal(r.state, 'signed-out');
later();
r = await check('codex-cli', { spawn: async () => run('Logged in') });
assert.equal(r.state, 'connected');
later();
r = await check('gemini-cli', { exists: () => true, home: root });
assert.equal(r.state, 'connected');

later();
const SECRET = 'sk-super-secret-value';
const realLookup = (await import('../dist/providers/api-key.js')).apiKeySource;
const noStore = { spawn: () => ({ status: 1, stdout: '', stderr: '' }), platform: 'linux' };
r = await check('openai-api', {
  env: { NATIV_OPENAI_API_KEY: SECRET },
  keySource: (p, d) => realLookup(p, { ...d, ...noStore }),
});
assert.equal(r.state, 'connected');
assert.equal(r.via, 'api-key');
assert.deepEqual(r.variables, ['NATIV_OPENAI_API_KEY']);
assert.deepEqual(r.sources, { NATIV_OPENAI_API_KEY: 'nativ environment variable' });
assert.equal(JSON.stringify(r).includes(SECRET), false);
later();
// The generic variable is ignored.
r = await check('openai-api', { env: { OPENAI_API_KEY: SECRET } });
assert.equal(r.state, 'signed-out');
later();
r = await check('claude-api', { keySource: () => 'system credential store' });
assert.equal(r.state, 'connected');
assert.deepEqual(r.sources, { 'credential store': 'system credential store' });
later();
const unavailable = Object.assign(new Error('store down'), { code: 'CREDENTIAL_STORE_UNAVAILABLE' });
r = await check('gemini-api', { keySource: () => { throw unavailable; } });
assert.equal(r.state, 'unreachable');
assert.deepEqual(r.sources, { 'credential store': 'system credential store unavailable' });
later();
await assert.rejects(
  check('claude-api', { keySource: () => { throw new Error('boom'); } }),
  /boom/,
);
later();
r = await check('gemini-api', {});
assert.equal(r.state, 'signed-out');

// A second call within 60 s uses the cache and does not spawn again.
later();
let calls = 0;
const spawn = async () => { calls += 1; return run(''); };
await check('codex-cli', { spawn });
t += 30_000;
await check('codex-cli', { spawn });
assert.equal(calls, 1);
const raw = fs.readFileSync(path.join(root, '.nativ', 'provider-state.json'), 'utf8');
assert.equal(raw.includes(SECRET), false);
// fresh skips a cached connected result within the TTL and probes again.
later();
await check('codex-cli', { spawn: async () => run('Logged in') });
let probes = 0;
r = await check('codex-cli', {
  fresh: true,
  spawn: async () => { probes += 1; return run('', 1); },
});
assert.equal(probes, 1);
assert.equal(r.state, 'signed-out');
console.log('provider access tests passed');

// Real defaults: PATH lookup against a temp dir, no shell.
const { findOnPath } = await import('../dist/providers/access.js');
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-bin-'));
fs.writeFileSync(path.join(bin, 'fakecli.cmd'), '');
assert.ok(findOnPath('fakecli', { PATH: bin, PATHEXT: '.EXE;.CMD' }, 'win32'));
assert.ok(findOnPath('FAKECLI', { PATH: bin, PATHEXT: '.cmd' }, 'win32'));
assert.equal(findOnPath('fakecli', { PATH: bin }, 'linux'), null);
assert.equal(findOnPath('nothere', { PATH: bin }, 'win32'), null);
later();
r = await check('codex-cli', { env: { PATH: bin }, hasBinary: undefined });
assert.equal(r.state, 'not-installed');
