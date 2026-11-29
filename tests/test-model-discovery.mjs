import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listModels } from '../dist/providers/discovery.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-disc-'));
const t = 1_000_000;
let listCalls = 0;
const catalog = {
  models: [
    { slug: 'm-a', visibility: 'list' },
    { slug: 'm-b', visibility: 'list' },
    { slug: 'm-hidden', visibility: 'hide' },
  ],
};
const spawn = async (command, args) => {
  const ok = { code: 0, stderr: '', timedOut: false };
  if (args.includes('models')) {
    listCalls += 1;
    return { ...ok, stdout: JSON.stringify(catalog) };
  }
  return { ...ok, stdout: 'ok' };
};
const test = async (name, body) => {
  await body();
};
const base = { now: () => t, env: {}, envFileNames: () => [], hasBinary: () => true, spawn };

// A provider without access lists price-file models, all locked.
const locked = await listModels(root, 'claude-cli', { ...base, hasBinary: () => false });
assert.equal(locked.locked, true);
assert.equal(locked.source, 'prices');
assert.ok(locked.models.length > 0 && locked.models.every((m) => m.locked));
assert.notEqual(locked.access.state, 'connected');

await test('cache and refresh', async () => {
// Cache, then refresh bypasses it; the fakes make codex connected, so this always runs.
const first = await listModels(root, 'codex-cli', base);
assert.equal(first.access.state, 'connected');
assert.equal(first.source, 'cli');
assert.equal(first.locked, false);
assert.deepEqual(first.models.map((m) => m.id), ['m-a', 'm-b']);
const before = listCalls;
const cached = await listModels(root, 'codex-cli', base);
assert.equal(cached.source, 'cache');
assert.equal(listCalls, before);
const fresh = await listModels(root, 'codex-cli', { ...base, refresh: true });
assert.equal(fresh.source, 'cli');
assert.ok(listCalls > before);
assert.equal(fresh.models[0].efforts, null);
});

// A connected gemini-api lists models from the API.
const geminiFetch = async () =>
  new Response(JSON.stringify({ models: [{ name: 'models/g-one' }] }), { status: 200 });
const gemini = await listModels(root, 'gemini-api', {
  ...base,
  env: { GEMINI_API_KEY: 'test-key-123' },
  fetch: geminiFetch,
});
assert.equal(gemini.access.state, 'connected');
assert.equal(gemini.source, 'api');
assert.deepEqual(gemini.models.map((m) => m.id), ['g-one']);
console.log('model discovery ok');
