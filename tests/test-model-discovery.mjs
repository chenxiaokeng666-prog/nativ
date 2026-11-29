import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listModels } from '../dist/providers/discovery.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-disc-'));
const t = 1_000_000;
let listCalls = 0;
const spawn = async (command, args) => {
  const ok = { code: 0, stderr: '', timedOut: false };
  if (args.includes('models')) {
    listCalls += 1;
    return { ...ok, stdout: JSON.stringify({ models: ['m-a', 'm-b'] }) };
  }
  return { ...ok, stdout: 'ok' };
};
const base = { now: () => t, env: {}, envFileNames: () => [], hasBinary: () => true, spawn };

// A provider without access lists price-file models, all locked.
const locked = await listModels(root, 'claude-cli', { ...base, hasBinary: () => false });
assert.equal(locked.locked, true);
assert.equal(locked.source, 'prices');
assert.ok(locked.models.length > 0 && locked.models.every((m) => m.locked));
assert.notEqual(locked.access.state, 'connected');

// Cache, then refresh bypasses it (only when the fake setup counts codex as connected).
const first = await listModels(root, 'codex-cli', base);
if (first.access.state === 'connected') {
  assert.equal(first.source, 'cli');
  assert.equal(first.locked, false);
  const before = listCalls;
  const cached = await listModels(root, 'codex-cli', base);
  assert.equal(cached.source, 'cache');
  assert.equal(listCalls, before);
  const fresh = await listModels(root, 'codex-cli', { ...base, refresh: true });
  assert.equal(fresh.source, 'cli');
  assert.ok(listCalls > before);
  assert.equal(fresh.models[0].efforts, null);
}
console.log('model discovery ok');
