import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCodexCliProvider, listCodexModelDetails, listCodexModels } from '../dist/providers/codex-cli.js';
import { createOpenAiApiProvider, listOpenAiModels } from '../dist/providers/openai-api.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-openai-test-'));
const KEY = 'sk-test-key-123';
const env = { NATIV_OPENAI_API_KEY: KEY };
const rejects = (p, code) =>
  assert.rejects(p, (e) => e.name === 'ProviderError' && e.code === code, `expected ${code}`);
const done = (stdout) => ({ code: 0, stdout, stderr: '', timedOut: false });
const req = { prompt: 'x', model: 'm' };

// codex: success, with args and stdin checked
{
  let seen;
  const item = { type: 'agent_message', text: '```json\n{"a":1}\n```' };
  const msg = JSON.stringify({ type: 'item.completed', item });
  const spawn = async (cmd, args, r) => {
    seen = { cmd, args, r };
    return done(`{"type":"turn.started"}\n${msg}\n`);
  };
  const p = createCodexCliProvider({ env: {}, spawn, hasBinary: () => true });
  const out = await p.complete({ prompt: 'hi', system: 'sys', model: 'm1', effort: 'high', json: true }, root);
  assert.equal(out, '{"a":1}');
  assert.equal(seen.cmd, 'codex');
  assert.deepEqual(seen.args.slice(0, 2), ['exec', '--json']);
  assert.ok(seen.args.includes('model_reasoning_effort=high'));
  assert.equal(seen.args[seen.args.indexOf('-m') + 1], 'm1');
  assert.equal(seen.r.input, 'sys\n\nhi');
  assert.equal(seen.r.env.NATIV_PROVIDER_CHILD, '1');
  assert.equal(p.hasCredentials(root), true);
}
// codex: failures
{
  const via = (r) => createCodexCliProvider({ env: {}, spawn: async () => r });
  const bare = { code: null, stdout: '', stderr: '', timedOut: false };
  // No model set: the CLI picks its own default, so no -m flag is passed.
  let noModelArgs;
  const agent = { type: 'agent_message', text: 'ok' };
  const noModel = async (cmd, args) => {
    noModelArgs = args;
    return done(JSON.stringify({ type: 'item.completed', item: agent }));
  };
  const bareProvider = createCodexCliProvider({ env: {}, spawn: noModel, hasBinary: () => true });
  assert.equal(await bareProvider.complete({ prompt: 'x' }, root), 'ok');
  assert.equal(noModelArgs.includes('-m'), false);
  const child = createCodexCliProvider({ env: { NATIV_PROVIDER_CHILD: '1' } });
  await rejects(child.complete(req, root), 'NO_CREDENTIALS');
  await rejects(via({ ...bare, notFound: true }).complete(req, root), 'NO_CREDENTIALS');
  await rejects(via({ ...bare, timedOut: true }).complete(req, root), 'TIMEOUT');
  await rejects(via({ ...bare, code: 1, stderr: 'Not logged in' }).complete(req, root), 'NO_CREDENTIALS');
  const limited = JSON.stringify({ type: 'turn.failed', error: { message: 'Usage limit reached' } });
  await rejects(via({ ...bare, code: 1, stdout: limited }).complete(req, root), 'RATE_LIMITED');
  const catalog = JSON.stringify({ models: [{ slug: 'a' }, { slug: 'b' }] });
  assert.deepEqual(await listCodexModels({ spawn: async () => done(catalog) }), ['a', 'b']);
  const mixed = JSON.stringify({
    models: [
      { slug: 'a', visibility: 'list' },
      { slug: 'h', visibility: 'hide' },
    ],
  });
  assert.deepEqual(await listCodexModels({ spawn: async () => done(mixed) }), ['a']);
  const withEfforts = JSON.stringify({
    models: [
      { slug: 'e', supported_reasoning_efforts: [{ effort: 'low' }, { effort: 'high' }] },
      { slug: 'f', supportedReasoningEfforts: ['medium'] },
      { slug: 'g' },
    ],
  });
  const details = await listCodexModelDetails({ spawn: async () => done(withEfforts) });
  assert.deepEqual(details, [
    { id: 'e', efforts: ['low', 'high'], defaultEffort: null },
    { id: 'f', efforts: ['medium'], defaultEffort: null },
    { id: 'g', efforts: null, defaultEffort: null },
  ]);
  // Real codex-cli 0.155.1 shape: effort objects plus default_reasoning_level.
  const real = JSON.stringify({
    models: [
      {
        slug: 'r',
        default_reasoning_level: 'medium',
        supported_reasoning_levels: [
          { effort: 'low', description: 'Fast' },
          { effort: 'medium', description: 'Balanced' },
          { effort: 'high', description: 'Deep' },
          { effort: 'xhigh', description: 'Deepest' },
        ],
      },
    ],
  });
  const realDetails = await listCodexModelDetails({ spawn: async () => done(real) });
  assert.deepEqual(realDetails, [
    { id: 'r', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'medium' },
  ]);
}
// openai: success, key only in header
{
  let seen;
  const fetchOk = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ choices: [{ message: { content: 'hello' } }] }), { status: 200 });
  };
  const p = createOpenAiApiProvider({ env, fetch: fetchOk });
  assert.equal(p.hasCredentials(root), true);
  assert.equal(await p.complete({ prompt: 'hi', system: 's', model: 'm1', effort: 'low' }, root), 'hello');
  assert.equal(seen.init.headers.Authorization, `Bearer ${KEY}`);
  assert.ok(!seen.url.includes(KEY));
  assert.ok(!seen.init.body.includes(KEY));
  assert.equal(JSON.parse(seen.init.body).reasoning_effort, 'low');
}
// openai: failures
{
  const emptyStore = { platform: 'darwin', spawn: () => ({ status: 44, stdout: '', stderr: '' }) };
  const withFetch = (f) => createOpenAiApiProvider({ env, fetch: f });
  const status = (s, headers) => async () => new Response('{}', { status: s, headers });
  const timeout = async () => {
    const e = new Error('t');
    e.name = 'TimeoutError';
    throw e;
  };
  await rejects(withFetch(status(200)).complete({ prompt: 'x' }, root), 'NO_MODEL');
  await rejects(withFetch(status(200)).complete(req, root), 'BAD_RESPONSE');
  await rejects(createOpenAiApiProvider({ env: { OPENAI_API_KEY: KEY }, credentials: emptyStore, fetch: status(200) }).complete(req, root), 'NO_CREDENTIALS');
  await rejects(withFetch(status(401)).complete(req, root), 'NO_CREDENTIALS');
  await rejects(withFetch(status(503)).complete(req, root), 'TRANSIENT');
  await rejects(withFetch(timeout).complete(req, root), 'TIMEOUT');
  await assert.rejects(
    withFetch(status(429, { 'retry-after': '7' })).complete(req, root),
    (e) => e.code === 'RATE_LIMITED' && e.retryAfterMs === 7000,
  );
  const ids = ['gpt-z', 'o9-mini', 'text-embedding-z', 'whisper-z', 'tts-z', 'dall-e-z', 'gpt-z-tts'];
  const body = JSON.stringify({ data: ids.map((id) => ({ id })) });
  const list = await listOpenAiModels(root, { env, fetch: async () => new Response(body) });
  assert.deepEqual(list, ['gpt-z', 'o9-mini']);
}
fs.rmSync(root, { recursive: true, force: true });
console.log('provider-openai ok');

await rejects(
  createOpenAiApiProvider({ env: { NATIV_OPENAI_API_KEY: 'k' }, fetch: async () => { throw new Error('no'); } })
    .complete({ prompt: 'x' }, root),
  'NO_MODEL',
);
