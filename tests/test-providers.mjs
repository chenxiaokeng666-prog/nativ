import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveState, statePath } from '../dist/modules/state/state-paths.js';
import {
  ProviderError,
  stripJsonFence,
  createClaudeCliProvider,
  createProviders,
  createGeminiApiProvider,
  parseLimitRetryAfter,
  resolveProviderChain,
  resolveProvider,
  completeWithChain,
  MAX_TRANSIENT_RETRIES,
  transientBackoffMs,
  providerCooldownRemaining,
  setProviderCooldown,
  PROVIDER_CHILD_ENV,
} from '../dist/providers/index.js';
import { resolveProviderKey } from '../dist/providers/anthropic-key.js';
import { clearCredentialMemo } from '../dist/core/credential-store.js';

// Fake credential store (secret-tool shape): the real OS store is never read.
const storeWith = (value) => ({
  platform: 'linux',
  spawn: () => (value === null ? { status: 1, stdout: '', stderr: '' } : { status: 0, stdout: value, stderr: '' }),
});
const noStore = storeWith(null);

console.log('--- Starting Provider Adapter Tests ---');

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-providers-test-'));
}

const cliJson = (over = {}) =>
  JSON.stringify({ type: 'result', subtype: 'success', is_error: false, api_error_status: null, result: '{"ok":true}', ...over });

const okSpawn = (stdout = cliJson(), extra = {}) => {
  const calls = [];
  const spawn = async (command, args, request) => {
    calls.push({ command, args, request });
    return { code: 0, stdout, stderr: '', timedOut: false, ...extra };
  };
  return { spawn, calls };
};

const REJECTS = async (promise, code) => {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof ProviderError, `expected ProviderError, got ${err}`);
    assert.equal(err.code, code);
    return true;
  });
};

// Test 1: code fences are stripped from JSON replies
{
  assert.equal(stripJsonFence('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(stripJsonFence('```\n{"a":1}\n```'), '{"a":1}');
  assert.equal(stripJsonFence(' {"a":1} '), '{"a":1}');
  console.log('✔ Test 1: stripJsonFence removes code fences and leaves plain JSON alone');
}

// Test 2: claude-cli launches a sandboxed headless call
{
  const root = tempRoot();
  const { spawn, calls } = okSpawn(cliJson({ result: '```json\n{"ok":true}\n```' }));
  const provider = createClaudeCliProvider({ spawn, hasBinary: () => true, env: { PATH: 'x' } });
  const text = await provider.complete({ system: 'JSON only.', prompt: 'hello', json: true }, root);

  assert.equal(text, '{"ok":true}', 'fence stripped when json requested');
  assert.equal(calls.length, 1);
  const { command, args, request } = calls[0];
  assert.equal(command, 'claude');
  assert.ok(args.includes('-p') && args.includes('--output-format') && args[args.indexOf('--output-format') + 1] === 'json');
  assert.ok(!args.includes('--model'), 'no model set: no model flag, the CLI picks its own');
  assert.equal(args[args.indexOf('--tools') + 1], '', 'all tools disabled');
  assert.ok(args.includes('--strict-mcp-config') && args.includes('--no-session-persistence'));
  assert.equal(args[args.indexOf('--system-prompt') + 1], 'JSON only.');
  assert.ok(!args.includes('--bare'), 'never --bare (needs an API key)');
  assert.ok(!args.some((a) => /dangerously|bypassPermissions/i.test(a)), 'never bypasses permissions');
  assert.ok(!args.includes('hello'), 'the prompt is not an argument (no shell quoting risk)');
  assert.equal(request.input, 'hello', 'the prompt travels on stdin');
  assert.equal(request.env[PROVIDER_CHILD_ENV], '1', 'children are marked so nothing recurses');
  assert.notEqual(path.resolve(request.cwd), path.resolve(root), 'runs from a neutral directory, not the project');
  assert.deepEqual(fs.readdirSync(request.cwd), [], 'the neutral directory holds no project files');

  const plain = await createClaudeCliProvider({ spawn: okSpawn(cliJson({ result: 'plain text' })).spawn, hasBinary: () => true }).complete({ prompt: 'x', model: 'sonnet' }, root);
  assert.equal(plain, 'plain text');
  const pinnedSpawn = okSpawn(cliJson({ result: 'x' }));
  await createClaudeCliProvider({ spawn: pinnedSpawn.spawn, hasBinary: () => true }).complete({ prompt: 'x', model: 'sonnet' }, root);
  const pinnedArgs = pinnedSpawn.calls[0].args;
  assert.equal(pinnedArgs[pinnedArgs.indexOf('--model') + 1], 'sonnet', 'a model from settings is passed');
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 2: claude-cli is headless, tool-less, off-project, and never bypasses permissions');
}

// Test 3: claude-cli failure mapping
const NOW_MS = 1_760_000_000_000;
{
  const root = tempRoot();
  const make = (spawnResult) =>
    createClaudeCliProvider({ spawn: async () => ({ code: 0, stdout: '', stderr: '', timedOut: false, ...spawnResult }), hasBinary: () => true, now: () => NOW_MS });

  await REJECTS(make({ notFound: true, code: null }).complete({ prompt: 'x' }, root), 'NO_CREDENTIALS');
  await REJECTS(make({ timedOut: true, code: null }).complete({ prompt: 'x', timeoutMs: 5 }, root), 'TIMEOUT');
  await REJECTS(make({ stdout: cliJson({ is_error: true, result: 'Please run /login to sign in' }), code: 1 }).complete({ prompt: 'x' }, root), 'NO_CREDENTIALS');
  await REJECTS(make({ stdout: cliJson({ is_error: true, result: 'boom' }), code: 1 }).complete({ prompt: 'x' }, root), 'BAD_RESPONSE');
  await REJECTS(make({ stdout: 'not json at all', code: 0 }).complete({ prompt: 'x' }, root), 'BAD_RESPONSE');
  await REJECTS(make({ stdout: cliJson({ result: '   ' }) }).complete({ prompt: 'x' }, root), 'BAD_RESPONSE');

  // A subscription usage limit becomes RATE_LIMITED with the reset time when the CLI gives one
  const resetEpoch = NOW_MS / 1000 + 3600; // one hour after the injected clock (10-digit epoch seconds, as the CLI emits)
  const limited = make({ stdout: cliJson({ is_error: true, result: `Claude usage limit reached|${Math.floor(resetEpoch)}` }), code: 1 });
  await assert.rejects(limited.complete({ prompt: 'x' }, root), (err) => {
    assert.equal(err.code, 'RATE_LIMITED');
    assert.ok(err.retryAfterMs > 3_500_000 && err.retryAfterMs <= 3_600_000, `retryAfterMs was ${err.retryAfterMs}`);
    return true;
  });
  // ...and no wait of its own when it does not: the registry applies limits.cooldownMinutes
  await assert.rejects(make({ stdout: cliJson({ is_error: true, result: 'You have hit your usage limit.' }), code: 1 }).complete({ prompt: 'x' }, root), (err) => {
    assert.equal(err.code, 'RATE_LIMITED');
    assert.equal(err.retryAfterMs, undefined);
    return true;
  });
  await assert.rejects(make({ stdout: cliJson({ is_error: true, api_error_status: 429, result: 'slow down' }), code: 1 }).complete({ prompt: 'x' }, root), (err) => err.code === 'RATE_LIMITED');
  assert.equal(parseLimitRetryAfter('no epoch here', 0), undefined);

  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 3: claude-cli maps missing binary, timeout, login, limit and garbage to typed errors');
}

// Test 4: claude-cli never recurses and needs the binary
{
  const root = tempRoot();
  const guarded = createClaudeCliProvider({ spawn: okSpawn().spawn, hasBinary: () => true, env: { [PROVIDER_CHILD_ENV]: '1' } });
  assert.equal(guarded.hasCredentials(root), false, 'unavailable inside a provider child');
  await REJECTS(guarded.complete({ prompt: 'x' }, root), 'NO_CREDENTIALS');
  assert.equal(createClaudeCliProvider({ hasBinary: () => false }).hasCredentials(root), false, 'no binary, no provider');
  assert.equal(createClaudeCliProvider({ hasBinary: () => true }).hasCredentials(root), true);
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 4: claude-cli refuses to nest and reports availability from the binary');
}

// Test 5: every provider is registered; the Anthropic key is still found for redaction
{
  const root = tempRoot();
  assert.deepEqual(Object.keys(createProviders({})).sort(), ['antigravity-cli', 'claude-api', 'claude-cli', 'codex-cli', 'gemini-api', 'gemini-cli', 'openai-api'], 'all seven providers');
  const resolve = (env, store = noStore) => {
    clearCredentialMemo();
    return resolveProviderKey('claude-api', { credentials: store }, env);
  };
  assert.equal(resolve({}), null, 'no key, no value');
  assert.equal(resolve({ NATIV_ANTHROPIC_API_KEY: '  sk-ant-env-1234567890 ' }), 'sk-ant-env-1234567890', 'NATIV_ANTHROPIC_API_KEY read, trimmed');
  assert.equal(resolve({ ANTHROPIC_API_KEY: 'sk-ant-generic-1234567890' }), null, 'generic ANTHROPIC_API_KEY in the environment is ignored');
  fs.writeFileSync(path.join(root, '.env'), 'ANTHROPIC_API_KEY="sk-ant-file-1234567890"\n', 'utf8');
  assert.equal(resolve({}), null, 'generic ANTHROPIC_API_KEY in .env is ignored');
  assert.equal(resolve({}, storeWith(' sk-ant-store-1234567890\n')), 'sk-ant-store-1234567890', 'fake store key read, trimmed');
  clearCredentialMemo();
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 5: all seven providers exist; the Anthropic key is still resolved so it can be redacted');
}

// Test 6: gemini keeps the header-only key and typed errors
{
  const root = tempRoot();
  const KEY = 'test-gemini-key-123456';
  const calls = [];
  const fetchWith = (make) => async (url, init) => {
    calls.push({ url: String(url), init });
    return make();
  };
  const okBody = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '```json\n{"g":1}\n```' }] } }] }), { status: 200 });

  const provider = createGeminiApiProvider({ fetch: fetchWith(okBody), env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore });
  assert.equal(provider.hasCredentials(root), true);
  assert.equal(await provider.complete({ prompt: 'hi', json: true, model: 'gemini-custom' }, root), '{"g":1}');
  const { url, init } = calls[0];
  assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-custom:generateContent$/, 'no query string');
  assert.equal(init.headers['x-goog-api-key'], KEY);
  assert.ok(!url.includes(KEY) && !init.body.includes(KEY), 'the key is only ever in the header');
  assert.ok(init.signal, 'a timeout signal is attached');
  assert.equal(JSON.parse(init.body).generationConfig.responseMimeType, 'application/json');

  const req = { prompt: 'x', model: 'gemini-custom' };
  await assert.rejects(createGeminiApiProvider({ fetch: fetchWith(() => new Response('{}', { status: 429, headers: { 'retry-after': '12' } })), env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore }).complete(req, root), (err) => err.code === 'RATE_LIMITED' && err.retryAfterMs === 12_000);
  await REJECTS(createGeminiApiProvider({ fetch: fetchWith(() => new Response('{}', { status: 403 })), env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore }).complete(req, root), 'NO_CREDENTIALS');
  await REJECTS(createGeminiApiProvider({ fetch: fetchWith(() => new Response('{}', { status: 503 })), env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore }).complete(req, root), 'TRANSIENT');
  await REJECTS(createGeminiApiProvider({ fetch: fetchWith(() => new Response('{}', { status: 400 })), env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore }).complete(req, root), 'BAD_RESPONSE');
  await REJECTS(createGeminiApiProvider({ fetch: fetchWith(() => { throw new TypeError('fetch failed'); }), env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore }).complete(req, root), 'TRANSIENT');
  await REJECTS(createGeminiApiProvider({ fetch: fetchWith(() => new Response('{}', { status: 200 })), env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore }).complete(req, root), 'BAD_RESPONSE');
  await REJECTS(
    createGeminiApiProvider({ fetch: async () => { throw Object.assign(new Error('aborted'), { name: 'TimeoutError' }); }, env: { NATIV_GEMINI_API_KEY: KEY }, credentials: noStore }).complete(req, root),
    'TIMEOUT',
  );
  await REJECTS(createGeminiApiProvider({ fetch: fetchWith(okBody), env: {}, credentials: noStore }).complete(req, root), 'NO_CREDENTIALS');

  fs.writeFileSync(path.join(root, '.env'), 'GOOGLE_API_KEY="alias-key-1"\n', 'utf8');
  clearCredentialMemo();
  const generic = { GOOGLE_API_KEY: 'alias-key-1', GEMINI_API_KEY: 'alias-key-2' };
  assert.equal(createGeminiApiProvider({ env: generic, credentials: noStore }).hasCredentials(root), false, 'generic names, in the environment or .env, are ignored');
  clearCredentialMemo();
  assert.equal(createGeminiApiProvider({ env: { NATIV_GEMINI_API_KEY: 'k' }, credentials: noStore }).hasCredentials(root), true, 'the NATIV_ variable is used');
  clearCredentialMemo();
  assert.equal(createGeminiApiProvider({ env: {}, credentials: storeWith('stored-key-1') }).hasCredentials(root), true, 'a fake store key is used');
  clearCredentialMemo();
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 6: gemini sends its key in a header and maps its failures');
}

// Shared registry deps: claude-cli available via a scripted spawn, no API keys anywhere
const registryDeps = (over = {}) => ({
  hasBinary: () => true,
  env: {},
  credentials: noStore,
  spawn: okSpawn().spawn,
  fetch: async () => new Response('{}', { status: 500 }),
  ...over,
});

// nativ's own keys, as the NATIV_ variables in an injected environment
const keys = { NATIV_GEMINI_API_KEY: 'g-key-1234', NATIV_ANTHROPIC_API_KEY: 'sk-ant-x-1234567890' };

// Test 7: default chain, explicit choice and config
{
  const root = tempRoot();
  const only = resolveProviderChain('triage', root, { deps: registryDeps() });
  assert.deepEqual(only.map((p) => p.id), ['claude-cli'], 'with just a Claude login, only claude-cli is available');

  fs.writeFileSync(path.join(root, '.env'), 'ANTHROPIC_API_KEY="sk-ant-x-1234567890"\nGEMINI_API_KEY="g-key-1234"\n', 'utf8');
  assert.deepEqual(resolveProviderChain('triage', root, { deps: registryDeps() }).map((p) => p.id), ['claude-cli'], 'no automatic fallback: only the role provider');
  const withFallback = { providers: { fallback: 'gemini-api' }, models: { 'gemini-api': 'g-own' } };
  assert.deepEqual(resolveProviderChain('triage', root, { config: withFallback, deps: registryDeps() }).map((p) => p.id), ['claude-cli'], 'generic keys in .env do not make the fallback available');
  assert.deepEqual(resolveProviderChain('triage', root, { config: withFallback, deps: registryDeps({ env: keys }) }).map((p) => p.id), ['claude-cli', 'gemini-api'], 'an explicit fallback extends the chain when the nativ key exists');
  assert.equal(resolveProvider('architect', root, { deps: registryDeps() }).id, 'claude-cli');
  assert.deepEqual(resolveProviderChain('triage', root, { provider: 'gemini', deps: registryDeps({ env: keys }) }).map((p) => p.id), ['gemini-api'], 'explicit choice wins; gemini reads as gemini-api');

  fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
  fs.writeFileSync(path.join(root, '.nativ', 'config.json'), JSON.stringify({ providers: { triage: ['gemini', 'claude-cli'], worker: 'gemini', verifier: 'claude-api', pm: ['nope'] } }), 'utf8');
  assert.deepEqual(resolveProviderChain('triage', root, { deps: registryDeps({ env: keys }) }).map((p) => p.id), ['gemini-api', 'claude-cli'], 'per-role config order');
  assert.deepEqual(resolveProviderChain('worker', root, { deps: registryDeps({ env: keys }) }).map((p) => p.id), ['gemini-api']);
  assert.deepEqual(resolveProviderChain('pm', root, { deps: registryDeps({ env: keys }) }).map((p) => p.id), ['claude-cli'], 'unknown ids fall back to the default provider only');
  assert.deepEqual(resolveProviderChain('verifier', root, { deps: registryDeps({ env: keys }) }).map((p) => p.id), ['claude-api'], 'claude-api is a real provider with its nativ key');

  fs.writeFileSync(path.join(root, '.nativ', 'config.json'), '{not json', 'utf8');
  assert.throws(() => resolveProviderChain('triage', root, { deps: registryDeps({ env: keys }) }), /not valid JSON/, 'a corrupt config fails with the settings error');

  assert.equal(resolveProvider('triage', tempRoot(), { deps: registryDeps({ hasBinary: () => false }) }), null, 'nothing available resolves to null');
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 7: chain order, explicit override, per-role config and bad config');
}

// Test 8: cooldown skips a limited provider and expires
{
  const root = tempRoot();
  fs.mkdirSync(path.join(root, '.ai'));
  let clock = 5_000_000;
  const deps = registryDeps({ now: () => clock, env: keys });
  const config = { providers: { fallback: 'gemini-api' }, models: { 'gemini-api': 'g-own' } };

  assert.equal(providerCooldownRemaining(root, 'claude-cli', clock), 0);
  setProviderCooldown(root, 'claude-cli', 60_000, clock);
  assert.equal(providerCooldownRemaining(root, 'claude-cli', clock), 60_000);
  assert.deepEqual(resolveProviderChain('triage', root, { config, deps }).map((p) => p.id), ['gemini-api'], 'a cooling provider is skipped');
  assert.ok(fs.existsSync(statePath(resolveState(root), 'providerState')), 'cooldown is persisted');

  clock += 59_000;
  assert.deepEqual(resolveProviderChain('triage', root, { config, deps }).map((p) => p.id), ['gemini-api'], 'still cooling at 59s');
  clock += 2_000;
  assert.deepEqual(resolveProviderChain('triage', root, { config, deps }).map((p) => p.id), ['claude-cli', 'gemini-api'], 'available again after expiry');
  assert.equal(providerCooldownRemaining(root, 'claude-cli', clock), 0);
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 8: cooldown skips a limited provider and clears on expiry');
}

// Test 9: completeWithChain falls through, records limits, and reports what answered
{
  const root = tempRoot();
  let clock = 9_000_000;
  const limitedSpawn = okSpawn(cliJson({ is_error: true, result: 'usage limit reached' })).spawn;
  const geminiOk = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"from":"gemini"}' }] } }] }), { status: 200 });
  let cliCalls = 0;
  const spawn = async (...a) => {
    cliCalls++;
    const r = await limitedSpawn(...a);
    return { ...r, code: 1 };
  };
  const deps = registryDeps({ spawn, fetch: geminiOk, now: () => clock, env: keys });

  const config = { providers: { fallback: 'gemini-api' }, models: { 'gemini-api': 'model-a' } };
  const first = await completeWithChain('triage', root, { prompt: 'p', json: true }, { config, deps });
  assert.equal(first.provider, 'gemini-api', 'falls through to the explicit fallback on a limit');
  assert.equal(first.model, 'model-a', 'reports the model actually called');
  assert.equal(first.text, '{"from":"gemini"}');
  assert.equal(cliCalls, 1);
  assert.equal(providerCooldownRemaining(root, 'claude-cli', clock), 20 * 60_000, 'no config: the 20 minute default');

  const second = await completeWithChain('triage', root, { prompt: 'p' }, { config, deps });
  assert.equal(second.provider, 'gemini-api');
  assert.equal(cliCalls, 1, 'the second call does not retry the limited provider');

  // Per-provider model override from config
  const seenModels = [];
  const model = await completeWithChain('triage', root, { prompt: 'p' }, {
    config: { providers: { fallback: 'gemini-api' }, models: { 'gemini-api': 'gemini-pinned' } },
    deps: { ...deps, fetch: async (url) => { seenModels.push(String(url)); return geminiOk(); } },
  });
  assert.equal(model.model, 'gemini-pinned');
  assert.ok(seenModels[0].includes('/models/gemini-pinned:'));

  // Everything failing surfaces the last typed error; nothing available says NO_CREDENTIALS
  const failing = registryDeps({ env: keys, fetch: async () => new Response('{}', { status: 400 }), spawn: async () => ({ code: 1, stdout: cliJson({ is_error: true, result: 'boom' }), stderr: '', timedOut: false }) });
  await REJECTS(completeWithChain('triage', root, { prompt: 'p' }, { config, deps: { ...failing, now: () => clock + 10 * 3_600_000 } }), 'BAD_RESPONSE');
  await REJECTS(completeWithChain('triage', tempRoot(), { prompt: 'p' }, { deps: registryDeps({ hasBinary: () => false }) }), 'NO_CREDENTIALS');

  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 9: completeWithChain falls through, remembers limits, honors model config and reports failure');
}

// Test 10: transient failures are retried on the same provider with backoff, then fall through
{
  const root = tempRoot();
  const config = { providers: { triage: 'gemini-api' }, models: { 'gemini-api': 'model-a' } };
  const waits = [];
  const sleep = async (ms) => { waits.push(ms); };
  const ok = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'fine' }] } }] }), { status: 200 });
  let calls = 0;
  const flaky = async () => (++calls < 3 ? new Response('{}', { status: 502 }) : ok());
  const deps = { ...registryDeps({ hasBinary: () => false, env: keys, fetch: flaky }), sleep };
  const recovered = await completeWithChain('triage', root, { prompt: 'p' }, { config, deps });
  assert.equal(recovered.text, 'fine', 'two 502s then success: the call recovers');
  assert.equal(calls, 3);
  assert.equal(waits.length, 2, 'it waited before each retry');
  assert.ok(waits[0] >= 500 && waits[0] <= 750 && waits[1] >= 1000 && waits[1] <= 1500, `backoff grows with jitter: ${waits}`);

  calls = 0;
  const down = { ...registryDeps({ hasBinary: () => false, env: keys, fetch: async () => { calls++; return new Response('{}', { status: 503 }); } }), sleep };
  await REJECTS(completeWithChain('triage', root, { prompt: 'p' }, { config, deps: down }), 'TRANSIENT');
  assert.equal(calls, 1 + MAX_TRANSIENT_RETRIES, 'retries are bounded');

  calls = 0;
  const fatal = { ...registryDeps({ hasBinary: () => false, env: keys, fetch: async () => { calls++; return new Response('{}', { status: 400 }); } }), sleep };
  await REJECTS(completeWithChain('triage', root, { prompt: 'p' }, { config, deps: fatal }), 'BAD_RESPONSE');
  assert.equal(calls, 1, 'a request the provider rejected is not retried');
  assert.equal(transientBackoffMs(0, () => 0), 500);
  assert.equal(transientBackoffMs(1, () => 1), 1500);
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 10: network errors and 5xx are retried twice with jittered backoff; other failures are not');
}

// Test 11: the role's model and effort go to its provider only; a fallback uses its own default
{
  const root = tempRoot();
  const geminiOk = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'g' }] } }] }), { status: 200 });
  const flag = (args, name) => args[args.indexOf(name) + 1];

  const ok = okSpawn(cliJson({ result: 'c' }));
  const roleConfig = { roles: { triage: { provider: 'claude-cli', model: 'opus', effort: 'high' } }, providers: { fallback: 'gemini-api' }, models: { 'gemini-api': 'g-own' } };
  const first = await completeWithChain('triage', root, { prompt: 'p' }, { config: roleConfig, deps: registryDeps({ spawn: ok.spawn, env: keys }) });
  assert.equal(first.model, 'opus');
  assert.equal(flag(ok.calls[0].args, '--model'), 'opus');
  assert.equal(flag(ok.calls[0].args, '--effort'), 'high');

  const unset = okSpawn(cliJson({ result: 'c' }));
  await completeWithChain('triage', root, { prompt: 'p' }, { config: {}, deps: registryDeps({ spawn: unset.spawn }) });
  assert.ok(!unset.calls[0].args.includes('--effort') && !unset.calls[0].args.includes('--model'), 'no effort and no model when unset');

  const limited = async () => ({ code: 1, stdout: cliJson({ is_error: true, result: 'usage limit reached' }), stderr: '', timedOut: false });
  const urls = [];
  const fell = await completeWithChain('triage', root, { prompt: 'p', model: 'opus' }, {
    config: roleConfig,
    deps: registryDeps({ spawn: limited, env: keys, fetch: async (url) => { urls.push(String(url)); return geminiOk(); } }),
  });
  assert.equal(fell.provider, 'gemini-api');
  assert.ok(fell.model === 'g-own' && !urls[0].includes('opus'), 'the fallback does not get the role model');

  const legacy = okSpawn(cliJson({ result: 'c' }));
  await completeWithChain('triage', tempRoot(), { prompt: 'p' }, { config: { providers: { triage: 'claude-cli' }, models: { 'claude-cli': 'sonnet' } }, deps: registryDeps({ spawn: legacy.spawn }) });
  assert.equal(flag(legacy.calls[0].args, '--model'), 'sonnet');

  const gem = await completeWithChain('triage', tempRoot(), { prompt: 'p' }, {
    config: { roles: { triage: { provider: 'gemini-api', model: 'g-role' } } },
    deps: registryDeps({ env: keys, fetch: async (url) => { urls.push(String(url)); return geminiOk(); } }),
  });
  assert.equal(gem.model, 'g-role', 'a role on gemini-api gets its model');
  assert.ok(urls.at(-1).includes('/models/g-role:'));

  assert.throws(() => resolveProviderChain('triage', root, { config: { roles: { triage: { effort: 'huge' } } }, deps: registryDeps() }), /roles.triage.effort/);
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 11: role provider, model and effort apply to that provider only');
}

// Test 12: writing a cooldown keeps the other keys in provider-state.json
{
  const root = tempRoot();
  fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
  const file = path.join(root, '.nativ', 'provider-state.json');
  fs.writeFileSync(file, JSON.stringify({ access: { 'claude-cli': { ok: true } } }));
  setProviderCooldown(root, 'claude-cli', 1000, 5);
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(state.access, { 'claude-cli': { ok: true } });
  assert.equal(state.cooldownUntil['claude-cli'], 1005);
  fs.rmSync(root, { recursive: true, force: true });
  console.log('✔ Test 12: cooldown writes keep the access results');
}

console.log('\n🎉 ALL PROVIDER ADAPTER TESTS PASSED!');
