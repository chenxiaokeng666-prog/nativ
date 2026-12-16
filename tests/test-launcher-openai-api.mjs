import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createOpenAiApiLauncher, openAiApiLauncher } from '../dist/runner/launchers/openai-api.js';

console.log('--- Starting OpenAI API launcher tests ---');
assert.equal(openAiApiLauncher.id, 'openai-api');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-oai-'));
const usage = { prompt_tokens: 10, completion_tokens: 5 };
const call = (id, args) => ({
  id, type: 'function', function: { name: 'str_replace_based_edit_tool', arguments: JSON.stringify(args) },
});
const reply = (message, finish) => ({ model: 'm', usage, choices: [{ finish_reason: finish, message }] });
const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const make = (doFetch, key = 'k') => createOpenAiApiLauncher({ resolveKey: () => key, fetch: doFetch });
const request = () => {
  const seen = { parts: [], usage: [], steps: 0 };
  const req = {
    cwd: dir, prompt: 'go', model: 'm', effort: null,
    onPart: (p) => seen.parts.push(...p), onUsage: (u) => seen.usage.push(u), onStep: () => seen.steps++,
  };
  return { seen, req };
};

{
  const replies = [
    reply({
      content: 'writing',
      tool_calls: [call('t1', { command: 'create', path: 'a.txt', file_text: 'hi\n' })],
    }, 'tool_calls'),
    reply({ content: 'done' }, 'stop'),
  ];
  const headers = [];
  const { seen, req } = request();
  const out = await make(async (url, init) => {
    headers.push(init.headers.authorization);
    return json(replies.shift());
  }).start(req).wait();
  assert.equal(out.reason, 'done');
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'hi\n');
  assert.deepEqual(headers, ['Bearer k', 'Bearer k']);
  assert.equal(seen.steps, 1);
  assert.equal(seen.usage.at(-1).turns, 2);
  assert.equal(seen.parts.find(([t]) => t === 'tool_result')[1].isError, false);
}

{
  const escape = call('t2', { command: 'create', path: '../escape.txt', file_text: 'x' });
  const replies = [reply({ tool_calls: [escape] }, 'tool_calls'), reply({ content: 'ok' }, 'stop')];
  const { seen, req } = request();
  await make(async () => json(replies.shift())).start(req).wait();
  assert.equal(seen.parts.find(([t]) => t === 'tool_result')[1].isError, true);
  assert.ok(!fs.existsSync(path.join(dir, '..', 'escape.txt')));
}

{
  const { req } = request();
  const out = await make(async () => json({}), null).start(req).wait();
  assert.equal(out.reason, 'auth', 'no key is an auth outcome');
}
{
  const { req } = request();
  const out = await make(async () => json({}, 401)).start(req).wait();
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
  const { seen, req } = request();
  const out = await make(async () => json({})).start({ ...req, model: null }).wait();
  assert.equal(out.reason, 'error');
  assert.ok(seen.parts[0][1].text.includes('No model'));
}

{
  const { postMessage, pendingMessages } = await import('../dist/core/inbox.js');
  postMessage(dir, 'run:r1', 'use tabs');
  postMessage(dir, 'run:other', 'not mine');
  const replies = [
    reply({ content: 'x', tool_calls: [call('t1', { command: 'view', path: 'a.txt' })] }, 'tool_calls'),
    reply({ content: 'done' }, 'stop'),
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
console.log('OpenAI API launcher tests passed');
