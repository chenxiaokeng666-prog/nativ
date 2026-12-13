import assert from 'node:assert/strict';
import {
  createAntigravityCliProvider, parseAntigravityModels, resolveAntigravityModel, listAntigravityModels,
} from '../dist/providers/antigravity-cli.js';
import { createProviders } from '../dist/providers/registry.js';

const MODELS = [
  'Fetching available models...',
  'gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)',
  'gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)',
  'gemini-3.8-flash-medium\tGemini 3.8 Flash (Medium)',
  'claude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)',
  'gpt-oss-120b-medium\tGPT-OSS 120B (Medium)',
  '',
].join('\n');

const ok = (stdout, code = 0, stderr = '') => ({ code, stdout, stderr, timedOut: false });
function fake(handler) {
  const calls = [];
  const spawn = async (command, args, req) => {
    calls.push({ command, args, req });
    return handler(args, req);
  };
  return { spawn, calls };
}

const models = parseAntigravityModels(MODELS);
const hydrogen = models.find((m) => m.base === 'gemini-4-hydrogen');
assert.deepEqual(hydrogen.efforts, ['low', 'high']);
assert.equal(hydrogen.ids.high, 'gemini-4-hydrogen-high');
const sonnet = models.find((m) => m.base === 'claude-sonnet-4-6');
assert.deepEqual(sonnet.efforts, []);
assert.equal(sonnet.label, 'Claude Sonnet 4.6 (Thinking)');
assert.equal(models.length, 4);

assert.equal(resolveAntigravityModel(models, 'gemini-4-hydrogen', 'high'), 'gemini-4-hydrogen-high');
assert.equal(resolveAntigravityModel(models, 'claude-sonnet-4-6', 'high'), 'claude-sonnet-4-6');

const list = fake(() => ok(MODELS));
assert.equal((await listAntigravityModels({ spawn: list.spawn, env: {} })).length, 4);

const wrap = (result) => [
  JSON.stringify({ event: 'init', session: 's' }),
  JSON.stringify({ event: 'result', result }),
].join('\n');
const reply = wrap({ status: 'SUCCESS', response: 'hi', usage: { total_tokens: 3 } });
const f = fake((args) => (args[0] === 'models' ? ok(MODELS) : ok(reply)));
const p = createAntigravityCliProvider({ spawn: f.spawn, env: {} });
assert.equal(await p.complete({ prompt: 'x', model: 'gemini-4-hydrogen', effort: 'high' }), 'hi');
const run = f.calls.find((c) => c.args[0] === '--output-format');
assert.deepEqual(run.args, [
  '--output-format', 'stream-json', '--input-format', 'stream-json',
  '--model', 'gemini-4-hydrogen-high',
]);
assert.equal(run.req.input, `${JSON.stringify({ event: 'user', message: { content: 'x' } })}\n`);
assert.ok(!run.args.includes('--dangerously-skip-permissions'));
assert.equal(run.req.env.NATIV_PROVIDER_CHILD, '1');

const g = fake(() => ok(reply));
await createAntigravityCliProvider({ spawn: g.spawn, env: {} }).complete({ prompt: 'x' });
assert.ok(!g.calls[0].args.includes('--model'));

const a = fake(() => ok(wrap({ status: 'ERROR', error: 'Authentication required' }), 1));
await assert.rejects(
  createAntigravityCliProvider({ spawn: a.spawn, env: {} }).complete({ prompt: 'x' }),
  (e) => e.code === 'NO_CREDENTIALS',
);

const guarded = { env: { NATIV_PROVIDER_CHILD: '1' }, hasBinary: () => true };
assert.equal(createAntigravityCliProvider(guarded).hasCredentials(), false);
assert.equal(createAntigravityCliProvider({ env: {}, hasBinary: () => true }).hasCredentials(), true);
assert.equal(createProviders({ env: {} })['antigravity-cli'].id, 'antigravity-cli');
console.log('antigravity provider ok');
