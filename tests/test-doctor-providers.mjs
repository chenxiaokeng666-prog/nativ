import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectChecks } from '../dist/commands/doctor.js';

console.log('--- Starting Doctor Providers Tests ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doctor-prov-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), '{"milestones":[]}');
fs.writeFileSync(
  path.join(root, '.nativ', 'config.json'),
  JSON.stringify({
    workerModels: { a: 'x' },
    queue: { checkModel: 'm1', fixModel: 'm2' },
    roles: { worker: { provider: 'codex-cli', model: 'gpt-x' } },
  }),
);

const spawn = async () => ({ notFound: true, code: null, stdout: '', stderr: '', timedOut: false });
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doctor-prov-home-'));
const providerDeps = { hasBinary: () => false, env: {}, spawn };
const checks = await collectChecks(root, {
  command: 'nativ',
  hasBinary: () => true,
  runVersion: () => ({ ok: true, output: '1' }),
  providerDeps,
  safety: { home: fakeHome, listIgnored: () => [] },
});
const find = (id) => checks.find((c) => c.id === id);

assert.match(find('access:claude-cli').message, /claude-cli: not-installed/);
assert.equal(find('access:gemini-api').status, 'info');

const locked = find('locked:worker');
assert.equal(locked.status, 'warn');
assert.match(locked.message, /^You can't use gpt-x\. /);
assert.match(locked.message, /the worker can't run on it\.$/);

const worker = find('legacy-key:workerModels');
assert.match(worker.message, /roles\.worker\.model/);
assert.equal(find('legacy-key:queue.checkModel').status, 'warn');
assert.match(find('legacy-key:queue.checkModel').message, /ignored/);
assert.match(find('legacy-key:queue.fixModel').message, /ignored/);

fs.rmSync(root, { recursive: true, force: true });
fs.rmSync(fakeHome, { recursive: true, force: true });
console.log('✔ Doctor lists provider access, locked roles and legacy keys');
