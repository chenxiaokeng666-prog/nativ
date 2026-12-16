import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startLogin } from '../dist/providers/login.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-login-'));
let loggedIn = true;
const calls = [];
const spawn = async (command, args) => {
  calls.push([command, ...args].join(' '));
  const isStatus = args.includes('status');
  const out = isStatus ? JSON.stringify({ loggedIn }) : 'SECRET-TOKEN';
  return { code: loggedIn || !isStatus ? 0 : 1, stdout: out, stderr: '', timedOut: false };
};
const base = { spawn, hasBinary: () => true, env: {}, keySource: () => null, refuse: () => false };

const refused = await startLogin(root, 'claude-cli', { ...base, refuse: () => true });
assert.equal(refused.state, 'failed');
assert.equal(calls.length, 0);

// A sign-in that stays open ends as connected once access reports connected.
const open = async (command, args) =>
  args.includes('status') ? { code: 0, stdout: '{"loggedIn":true}', stderr: '', timedOut: false }
    : new Promise(() => undefined);
let r0 = await startLogin(root, 'claude-cli', { ...base, spawn: open, pollMs: 10, timeoutMs: 5000 });
assert.equal(r0.state, 'connected');

const states = [];
let r = await startLogin(root, 'claude-cli', { ...base, onState: (s) => states.push(s) });
assert.deepEqual(states, ['connecting', 'waiting_browser', 'connected']);
assert.equal(r.state, 'connected');
assert.equal(calls[0], 'claude auth login');
assert.ok(!JSON.stringify(r).includes('SECRET'));

loggedIn = false;
r = await startLogin(root, 'claude-cli', { ...base, now: () => Date.now() + 1_000_000 });
assert.equal(r.state, 'failed');

r = await startLogin(root, 'claude-cli', {
  ...base, spawn: async () => ({ code: null, stdout: '', stderr: '', timedOut: true }),
});
assert.equal(r.reason, 'sign-in timed out');

r = await startLogin(root, 'codex-cli', {
  ...base, spawn: async () => ({ code: null, stdout: '', stderr: '', timedOut: false, notFound: true }),
});
assert.equal(r.reason, 'CLI not installed');

r = await startLogin(root, 'gemini-cli', base);
assert.equal(r.state, 'unsupported');
assert.ok(!fs.readdirSync(root, { recursive: true }).some((f) => /SECRET/.test(String(f))));
console.log('provider login ok');
