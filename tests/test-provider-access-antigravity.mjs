import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAccess } from '../dist/providers/access.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-agy-'));
const freshRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-agy-fresh-'));
let t = 1_000_000;
const base = { now: () => t, env: {}, keySource: () => null, hasBinary: () => true };
const run = (stdout, code = 0) => ({ code, stdout, stderr: '', timedOut: false });
const check = (deps) => checkAccess(root, 'antigravity-cli', { ...base, ...deps });
const later = () => { t += 120_000; };
const models = 'Fetching available models...\nmodel-a\tModel A\nmodel-b\tModel B\n';

let seen;
let r = await check({ spawn: async (c, a, req) => { seen = [c, a, req.timeoutMs]; return run(models); } });
assert.equal(r.state, 'connected');
assert.equal(r.expiresAt, null);
assert.deepEqual(seen, ['agy', ['models'], 20_000]);
later();
r = await check({ spawn: async () => run('Fetching available models...\nAuthentication required\n', 1) });
assert.equal(r.state, 'signed-out');
later();
r = await check({ spawn: async () => run('Fetching available models...\n', 1) });
assert.equal(r.state, 'signed-out');
later();
// A timeout with a cached result keeps the cached state.
r = await check({ spawn: async () => ({ code: null, stdout: '', stderr: '', timedOut: true }) });
assert.equal(r.state, 'signed-out');
later();
// A timeout with no cache is unreachable, never signed-out.
const timeout = { code: null, stdout: '', stderr: '', timedOut: true };
r = await checkAccess(freshRoot, 'antigravity-cli', { ...base, spawn: async () => timeout });
assert.equal(r.state, 'unreachable');
const hung = async () => ({ ...timeout, timedOut: false, code: null, notFound: false });
r = await checkAccess(freshRoot, 'antigravity-cli', { ...base, spawn: hung });
assert.equal(r.state, 'unreachable');
later();
r = await checkAccess(freshRoot, 'antigravity-cli', { ...base, hasBinary: () => false, spawn: async () => run('') });
assert.equal(r.state, 'not-installed');
console.log('antigravity access ok');
