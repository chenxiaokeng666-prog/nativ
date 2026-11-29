import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAccess } from '../dist/providers/access.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-agy-'));
let t = 1_000_000;
const base = { now: () => t, env: {}, envFileNames: () => [], hasBinary: () => true };
const run = (stdout, code = 0) => ({ code, stdout, stderr: '', timedOut: false });
const check = (deps) => checkAccess(root, 'antigravity-cli', { ...base, ...deps });
const later = () => { t += 120_000; };
const models = 'Fetching available models...\nmodel-a\tModel A\nmodel-b\tModel B\n';

let seen;
let r = await check({ spawn: async (c, a) => { seen = [c, a]; return run(models); } });
assert.equal(r.state, 'connected');
assert.equal(r.expiresAt, null);
assert.deepEqual(seen, ['agy', ['models']]);
later();
r = await check({ spawn: async () => run('Fetching available models...\nAuthentication required\n', 1) });
assert.equal(r.state, 'signed-out');
later();
r = await check({ spawn: async () => run('Fetching available models...\n', 1) });
assert.equal(r.state, 'signed-out');
later();
r = await check({ hasBinary: () => false, spawn: async () => run('') });
assert.equal(r.state, 'not-installed');
console.log('antigravity access ok');
