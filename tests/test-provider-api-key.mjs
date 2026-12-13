import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveApiKey, apiKeySource } from '../dist/providers/api-key.js';
import { clearCredentialMemo } from '../dist/core/credential-store.js';

// Fake linux secret-tool: a map behind spawn; "down" simulates a missing tool.
function fakeStore(initial = {}, down = false) {
  const store = new Map(Object.entries(initial));
  const spawn = (cmd, args, opts) => {
    if (down) return { status: null, stdout: '', stderr: '', error: new Error('ENOENT') };
    const acct = args[args.indexOf('account') + 1];
    if (args[0] === 'store') return (store.set(acct, opts.input), { status: 0, stdout: '', stderr: '' });
    if (args[0] === 'lookup') {
      return store.has(acct)
        ? { status: 0, stdout: store.get(acct), stderr: '' }
        : { status: 1, stdout: '', stderr: '' };
    }
    return { status: 1, stdout: '', stderr: '' };
  };
  return { spawn, platform: 'linux' };
}

const SECRET = 'sk-test-stored-value';
const fresh = (store, env = {}) => {
  clearCredentialMemo();
  return { ...store, env };
};

// Generic names ignored, in env and in a temp .env.
const dir = mkdtempSync(join(tmpdir(), 'nativ-key-'));
writeFileSync(join(dir, '.env'), 'ANTHROPIC_API_KEY=x\nOPENAI_API_KEY=y\n');
const generic = {
  ANTHROPIC_API_KEY: 'a',
  OPENAI_API_KEY: 'b',
  GEMINI_API_KEY: 'c',
  GOOGLE_API_KEY: 'd',
};
for (const p of ['claude-api', 'openai-api', 'gemini-api']) {
  assert.equal(resolveApiKey(p, fresh(fakeStore(), generic)), null);
  assert.equal(apiKeySource(p, fresh(fakeStore(), generic)), null);
}

// NATIV_ variable wins over the store.
const both = fresh(fakeStore({ 'claude-api': SECRET }), { NATIV_ANTHROPIC_API_KEY: 'from-env' });
assert.equal(resolveApiKey('claude-api', both), 'from-env');
assert.equal(apiKeySource('claude-api', both), 'nativ environment variable');
assert.equal(resolveApiKey('openai-api', fresh(fakeStore(), { NATIV_OPENAI_API_KEY: 'o' })), 'o');
assert.equal(resolveApiKey('gemini-api', fresh(fakeStore(), { NATIV_GEMINI_API_KEY: 'g' })), 'g');

// Store fallback and signed-out.
const stored = fresh(fakeStore({ 'gemini-api': SECRET }));
assert.equal(resolveApiKey('gemini-api', stored), SECRET);
assert.equal(apiKeySource('gemini-api', fresh(fakeStore({ 'gemini-api': SECRET }))), 'system credential store');
assert.equal(resolveApiKey('openai-api', fresh(fakeStore())), null);

// An unavailable store throws a coded error naming the store and variable.
const unavailable = (err) =>
  err.code === 'CREDENTIAL_STORE_UNAVAILABLE' &&
  err.message.includes('Linux Secret Service') &&
  err.message.includes('NATIV_ANTHROPIC_API_KEY');
assert.throws(() => resolveApiKey('claude-api', fresh(fakeStore({}, true))), unavailable);
assert.throws(() => apiKeySource('claude-api', fresh(fakeStore({}, true))), unavailable);
// A set variable wins without touching the store.
const withVar = { ...fresh(fakeStore({}, true)), env: { NATIV_ANTHROPIC_API_KEY: SECRET } };
assert.equal(resolveApiKey('claude-api', withVar), SECRET);

console.log('provider api key: ok');
