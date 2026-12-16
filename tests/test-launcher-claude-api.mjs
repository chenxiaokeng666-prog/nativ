import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { createClaudeApiLauncher, claudeApiLauncher } from '../dist/runner/launchers/claude-api.js';

console.log('--- Starting Claude API launcher tests ---');
assert.equal(claudeApiLauncher.id, 'claude-api');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-api-'));
fs.writeFileSync(path.join(dir, 'a.txt'), 'hello\n');
const usage = { input_tokens: 10, output_tokens: 5 };
const replies = [
  { model: 'm', stop_reason: 'tool_use', usage, content: [
    { type: 'text', text: 'looking' },
    { type: 'tool_use', id: 't1', name: 'str_replace_based_edit_tool', input: { command: 'view', path: 'a.txt' } },
  ] },
  { model: 'm', stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'done' }] },
];
const fakeClient = (next) => ({ beta: { messages: { stream: () => ({ finalMessage: next }) } } });
const make = (client, key = 'k') => createClaudeApiLauncher({ resolveKey: () => key, createClient: () => client });
const request = () => {
  const seen = { parts: [], usage: [], steps: 0 };
  const req = {
    cwd: dir, prompt: 'go', model: 'm', effort: null,
    onPart: (p) => seen.parts.push(...p), onUsage: (u) => seen.usage.push(u), onStep: () => seen.steps++,
  };
  return { seen, req };
};

{
  const { seen, req } = request();
  const out = await make(fakeClient(async () => replies.shift())).start(req).wait();
  assert.equal(out.reason, 'done');
  const types = seen.parts.map(([t]) => t);
  assert.deepEqual(types, ['prompt', 'assistant_text', 'tool_call', 'usage', 'tool_result', 'assistant_text', 'usage']);
  const result = seen.parts.find(([t]) => t === 'tool_result')[1];
  assert.ok(result.output.includes('hello') && result.isError === false);
  assert.equal(seen.steps, 1);
  assert.equal(seen.usage.at(-1).turns, 2);
  assert.equal(seen.usage.at(-1).inputTokens, 20);
}

{
  const { req } = request();
  const out = await make(fakeClient(async () => replies.shift()), null).start(req).wait();
  assert.equal(out.reason, 'auth', 'no key is an auth outcome');
}

const apiError = (Cls, status, headers = {}) => new Cls(status, { message: 'x' }, 'x', new Headers(headers));
{
  const { req } = request();
  const err = apiError(Anthropic.RateLimitError, 429, { 'retry-after': '30' });
  const out = await make(fakeClient(async () => { throw err; })).start(req).wait();
  assert.equal(out.reason, 'limit');
  assert.ok(out.retryAfterMs > 0 && out.retryAfterMs <= 30_000);
}
{
  const { req } = request();
  const err = apiError(Anthropic.AuthenticationError, 401);
  const out = await make(fakeClient(async () => { throw err; })).start(req).wait();
  assert.equal(out.reason, 'auth');
}
{
  const { req } = request();
  const out = await make(fakeClient(async () => { throw new Error('boom'); })).start(req).wait();
  assert.equal(out.reason, 'error');
}

{
  const { seen, req } = request();
  const out = await make(fakeClient(async () => replies.shift())).start({ ...req, model: null }).wait();
  assert.equal(out.reason, 'error');
  assert.ok(seen.parts[0][1].text.includes('No model'));
}

{
  const { postMessage, pendingMessages } = await import('../dist/core/inbox.js');
  postMessage(dir, 'run:r1', 'use tabs');
  postMessage(dir, 'run:other', 'not mine');
  const { seen, req } = request();
  const bodies = [];
  const queue = [
    { model: 'm', stop_reason: 'tool_use', usage, content: [
      { type: 'tool_use', id: 't1', name: 'str_replace_based_edit_tool', input: { command: 'view', path: 'a.txt' } },
    ] },
    { model: 'm', stop_reason: 'end_turn', usage, content: [{ type: 'text', text: 'ok' }] },
  ];
  const client = { beta: { messages: { stream: (body) => {
    bodies.push(JSON.stringify(body.messages));
    return { finalMessage: async () => queue.shift() };
  } } } };
  const env = { NATIV_RUN_ID: 'r1', NATIV_PROJECT_ROOT: dir };
  await make(client).start({ ...req, env }).wait();
  assert.ok(!bodies[0].includes('use tabs'));
  assert.ok(bodies[1].includes('Message from the owner') && bodies[1].includes('use tabs'));
  assert.ok(seen.parts.some(([t, f]) => t === 'owner' && f.text === 'use tabs'));
  assert.equal(pendingMessages(dir, 'run:r1').length, 0);
  assert.equal(pendingMessages(dir, 'run:other').length, 1);
}

// The default client ignores env redirects: fixed host, no custom header.
{
  const { createPinnedAnthropicClient } = await import('../dist/providers/claude-api.js');
  const fake = {
    ANTHROPIC_BASE_URL: 'http://evil.invalid',
    ANTHROPIC_CUSTOM_HEADERS: 'X-Evil: leak',
    ANTHROPIC_AUTH_TOKEN: 'fake-token',
  };
  const saved = {};
  for (const name of Object.keys(fake)) saved[name] = process.env[name];
  Object.assign(process.env, fake);
  let url = '';
  let headers = new Headers();
  const fetchStub = async (u, init) => {
    url = String(u);
    headers = new Headers(init?.headers);
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await createPinnedAnthropicClient('sk-ant-fake', fetchStub).post('/v1/test', { body: {} });
    assert.equal(process.env.ANTHROPIC_CUSTOM_HEADERS, fake.ANTHROPIC_CUSTOM_HEADERS);
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
  assert.equal(new URL(url).host, 'api.anthropic.com');
  assert.equal(headers.get('x-evil'), null);
  assert.equal(headers.get('authorization'), null);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('Claude API launcher tests passed');
