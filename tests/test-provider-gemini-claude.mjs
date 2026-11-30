import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGeminiCliProvider } from '../dist/providers/gemini-cli.js';
import { createClaudeApiProvider, listClaudeApiModels } from '../dist/providers/claude-api.js';
import { createGeminiApiProvider, listGeminiApiModels } from '../dist/providers/gemini.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-gc-test-'));
const rejects = (p, code) => assert.rejects(p, (e) => e.code === code, code);
const spawnWith = (result, calls = []) => async (cmd, args, req) => {
  calls.push({ cmd, args, req });
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...result };
};
const out = (o) => JSON.stringify(o);

// gemini-cli
const calls = [];
const cli = createGeminiCliProvider({
  spawn: spawnWith({ stdout: out({ response: '```json\n{"a":1}\n```' }) }, calls), hasBinary: () => true, env: {},
});
assert.equal(cli.id, 'gemini-cli');
assert.equal(cli.defaultModel, '');
assert.equal(cli.hasCredentials(root), true);
assert.equal(await cli.complete({ prompt: 'hi', json: true }, root), '{"a":1}');
assert.ok(!calls[0].args.includes('-m'), 'no model means the CLI default');
assert.equal(calls[0].req.env.NATIV_PROVIDER_CHILD, '1');
await cli.complete({ prompt: 'hi', model: 'm1' }, root);
assert.deepEqual(calls[1].args.slice(-2), ['-m', 'm1']);
const fail = (result) => createGeminiCliProvider({ spawn: spawnWith(result), env: {} }).complete({ prompt: 'x' }, root);
await rejects(fail({ code: 1, stdout: out({ error: { message: 'Please login to continue' } }) }), 'NO_CREDENTIALS');
await rejects(fail({ code: 1, stderr: 'Error 429: quota exhausted' }), 'RATE_LIMITED');
await rejects(fail({ code: 1, stderr: 'boom' }), 'BAD_RESPONSE');
await rejects(fail({ timedOut: true }), 'TIMEOUT');
await rejects(fail({ notFound: true }), 'NO_CREDENTIALS');
await rejects(fail({ stdout: out({ response: ' ' }) }), 'BAD_RESPONSE');
const nested = createGeminiCliProvider({ env: { NATIV_PROVIDER_CHILD: '1' }, hasBinary: () => true });
assert.equal(nested.hasCredentials(root), false);
await rejects(nested.complete({ prompt: 'x' }, root), 'NO_CREDENTIALS');

// claude-api
const KEY = 'sk-test-key-123456';
const fcalls = [];
const fetchWith = (make) => async (url, init) => {
  fcalls.push({ url: String(url), init });
  return make();
};
const ok = () => new Response(out({ content: [{ type: 'text', text: '{"c":1}' }] }), { status: 200 });
const api = createClaudeApiProvider({ fetch: fetchWith(ok), env: { NATIV_ANTHROPIC_API_KEY: KEY } });
assert.equal(api.id, 'claude-api');
assert.equal(api.hasCredentials(root), true);
assert.equal(await api.complete({ prompt: 'hi', system: 's', model: 'm', json: true }, root), '{"c":1}');
assert.equal(fcalls[0].init.headers['x-api-key'], KEY);
assert.ok(!fcalls[0].url.includes(KEY));
assert.equal(JSON.parse(fcalls[0].init.body).system, 's');
const apiWith = (make, env = { NATIV_ANTHROPIC_API_KEY: KEY }) =>
  createClaudeApiProvider({ fetch: fetchWith(make), env }).complete({ prompt: 'x', model: 'm' }, root);
await rejects(apiWith(() => new Response('{}', { status: 401 })), 'NO_CREDENTIALS');
await assert.rejects(
  apiWith(() => new Response('{}', { status: 429, headers: { 'retry-after': '7' } })),
  (e) => e.code === 'RATE_LIMITED' && e.retryAfterMs === 7000,
);
await rejects(apiWith(() => new Response('{}', { status: 503 })), 'TRANSIENT');
await rejects(apiWith(() => new Response('{}', { status: 400 })), 'BAD_RESPONSE');
const emptyStore = { platform: 'darwin', spawn: () => ({ status: 44, stdout: '', stderr: '' }) };
const bare = createClaudeApiProvider({ fetch: fetchWith(ok), env: { ANTHROPIC_API_KEY: KEY }, credentials: emptyStore });
await assert.rejects(
  bare.complete({ prompt: 'x', model: 'm' }, root),
  (e) => e.code === 'NO_CREDENTIALS' && /No nativ key for claude-api.*NATIV_ANTHROPIC_API_KEY/.test(e.message),
);
assert.equal(bare.hasCredentials(root), false, 'generic name is ignored');
await assert.rejects(
  api.complete({ prompt: 'x' }, root),
  (e) => e.code === 'NO_MODEL' && /roles.<role>.model/.test(e.message),
);
const list = await listClaudeApiModels(root, {
  fetch: fetchWith(() => new Response(out({ data: [{ id: 'a' }, { id: 'b' }] }), { status: 200 })),
  env: { NATIV_ANTHROPIC_API_KEY: KEY },
});
assert.deepEqual(list, ['a', 'b']);

// gemini-api
const g = createGeminiApiProvider({ fetch: fetchWith(() => new Response('{}')), env: { NATIV_GEMINI_API_KEY: KEY } });
assert.equal(g.id, 'gemini-api');
assert.equal(g.defaultModel, '');
await assert.rejects(g.complete({ prompt: 'x' }, root), (e) => e.code === 'NO_MODEL' && /roles.<role>.model/.test(e.message));

let seenGem;
const gemList = await listGeminiApiModels(root, {
  env: { NATIV_GEMINI_API_KEY: KEY },
  fetch: async (url, init) => {
    seenGem = { url, init };
    const models = [
      { name: 'models/g1', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/emb', supportedGenerationMethods: ['embedContent'] },
      { name: 'models/g2' },
    ];
    return new Response(out({ models }), { status: 200 });
  },
});
assert.deepEqual(gemList, ['g1', 'g2']);
assert.equal(seenGem.init.headers['x-goog-api-key'], KEY);
assert.ok(!String(seenGem.url).includes(KEY));
await assert.rejects(
  listGeminiApiModels(root, { env: { NATIV_GEMINI_API_KEY: KEY }, fetch: async () => new Response('{}', { status: 403 }) }),
  (e) => e.code === 'NO_CREDENTIALS',
);

console.log('provider gemini/claude tests passed');
