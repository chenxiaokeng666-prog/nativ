import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyLimitMs } from '../dist/core/verifier/task-verifier.js';

console.log('--- Verify full-suite timeout ---');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-vfs-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
const settings = { checks: { timeoutSeconds: 30, fullSuiteGateSeconds: 60, archiveSuiteMinutes: 5 } };
fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(settings));

const plain = { verificationCommand: 'node x.mjs' };
const full = { verificationCommand: 'npm run build && npm test' };
assert.equal(verifyLimitMs(plain, { cwd: dir }), 30_000);
assert.equal(verifyLimitMs(full, { cwd: dir }), 60_000);
assert.equal(verifyLimitMs(full, { cwd: dir, timeout: 5000 }), 5000);
assert.equal(verifyLimitMs({ ...full, verifyTimeoutMs: 7000 }, { cwd: dir }), 7000);

console.log('Verify full-suite timeout OK');
