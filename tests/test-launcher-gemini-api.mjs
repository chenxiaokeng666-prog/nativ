import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGeminiApiLauncher, geminiApiLauncher } from '../dist/runner/launchers/gemini-api.js';

console.log('--- Starting Gemini API launcher tests ---');
assert.equal(geminiApiLauncher.id, 'gemini-api');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-gemini-api-'));
const usageMetadata = { promptTokenCount: 10, candidatesTokenCount: 5 };
const edit = (args) => ({ name: 'str_replace_based_edit_tool', args });
const reply = (parts) => ({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata });
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const make = (doFetch, key = 'k') => createGeminiApiLauncher({ resolveKey: () => key, fetch: doFetch });
const request = (model = 'm') => {
  const seen = { parts: [], usage: [], steps: 0 };
  const req = {
    cwd: dir, prompt: 'go', model, effort: null,
    onPart: (p) => seen.parts.push(...p), onUsage: (u) => seen.usage.push(u), onStep: () => seen.steps++,
  };
  return { seen, req };
};

{
  const calls = [];
  const replies = [
    reply([
      { text: 'writing' },
      { functionCall: edit({ command: 'create', path: 'out.txt', file_text: 'hi' }) },
    ]),
    reply([{ text: 'done' }]),
  ];
  const doFetch = async (url, init) => {
    calls.push({ url, init });
    return json(replies.shift());
  };
  const { seen, req } = request();
  const out = await make(doFetch).start(req).wait();
  assert.equal(out.reason, 'done');
  assert.equal(fs.readFileSync(path.join(dir, 'out.txt'), 'utf8'), 'hi');
  assert.deepEqual(seen.parts.map(([t]) => t), [
    'prompt', 'assistant_text', 'tool_call', 'usage', 'tool_result', 'assistant_text', 'usage',
  ]);
  assert.equal(seen.steps, 1);
  assert.equal(seen.usage.at(-1).turns, 2);
  assert.equal(seen.usage.at(-1).inputTokens, 20);
  assert.ok(!calls[0].url.includes('key='), 'key is not in the URL');
  assert.equal(calls[0].init.headers['x-goog-api-key'], 'k');
  const second = JSON.parse(calls[1].init.body);
  assert.ok(second.contents.at(-1).parts[0].functionResponse.response.output.includes('created'));
}

{
  // A path outside the workspace is refused and reported as a tool error.
  const replies = [
    reply([{ functionCall: edit({ command: 'create', path: '../evil.txt', file_text: 'x' }) }]),
    reply([{ text: 'done' }]),
  ];
  const { seen, req } = request();
  await make(async () => json(replies.shift())).start(req).wait();
  assert.equal(seen.parts.find(([t]) => t === 'tool_result')[1].isError, true);
  assert.ok(!fs.existsSync(path.join(dir, '..', 'evil.txt')));
}

{
  const { req } = request();
  const out = await make(async () => json({}), null).start(req).wait();
  assert.equal(out.reason, 'auth', 'no key is an auth outcome');
}

for (const status of [401, 403]) {
  const { req } = request();
  const out = await make(async () => json({}, status)).start(req).wait();
  assert.equal(out.reason, 'auth');
}
{
  const { req } = request();
  const out = await make(async () => json({}, 429, { 'retry-after': '30' })).start(req).wait();
  assert.equal(out.reason, 'limit');
  assert.equal(out.retryAfterMs, 30_000);
}
{
  const { req } = request();
  const out = await make(async () => { throw new Error('boom'); }).start(req).wait();
  assert.equal(out.reason, 'error');
}
{
  const { seen, req } = request(null);
  let called = false;
  const out = await make(async () => { called = true; return json({}); }).start(req).wait();
  assert.equal(out.reason, 'error');
  assert.equal(called, false);
  assert.ok(seen.parts[0][1].text.includes('No model'));
}

{
  const { postMessage, pendingMessages } = await import('../dist/core/inbox.js');
  postMessage(dir, 'run:r1', 'use tabs');
  postMessage(dir, 'run:other', 'not mine');
  const replies = [
    reply([{ functionCall: edit({ command: 'view', path: 'out.txt' }) }]),
    reply([{ text: 'done' }]),
  ];
  const bodies = [];
  const { seen, req } = request();
  const env = { NATIV_RUN_ID: 'r1', NATIV_PROJECT_ROOT: dir };
  await make(async (url, init) => {
    bodies.push(String(init.body));
    return json(replies.shift());
  }).start({ ...req, env }).wait();
  assert.ok(!bodies[0].includes('use tabs'));
  assert.ok(bodies[1].includes('Message from the owner') && bodies[1].includes('use tabs'));
  assert.ok(seen.parts.some(([t, f]) => t === 'owner' && f.text === 'use tabs'));
  assert.equal(pendingMessages(dir, 'run:r1').length, 0);
  assert.equal(pendingMessages(dir, 'run:other').length, 1);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('Gemini API launcher tests passed');
