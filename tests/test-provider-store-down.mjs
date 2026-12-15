import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProviders, resolveProviderChain } from '../dist/providers/registry.js';
import { clearCredentialMemo } from '../dist/core/credential-store.js';
import { accessChecks } from '../dist/tools/doctor-checks.js';

// A Linux secret-tool that cannot start: the store is unavailable, as on WSL without a Secret Service.
const down = {
  spawn: () => ({ status: null, stdout: '', stderr: '', error: new Error('ENOENT') }),
  platform: 'linux',
};
const API = ['claude-api', 'openai-api', 'gemini-api'];

clearCredentialMemo();
const providers = createProviders({ credentials: down, env: {} });
for (const id of API) {
  assert.equal(providers[id].hasCredentials(os.tmpdir()), false, `${id}: no readable key, and no throw`);
}

// A NATIV_ variable still counts, without reading the store.
clearCredentialMemo();
const keyed = createProviders({ credentials: down, env: { NATIV_ANTHROPIC_API_KEY: 'sk-test-value' } });
assert.equal(keyed['claude-api'].hasCredentials(os.tmpdir()), true);

// The chain skips routes whose key cannot be read instead of throwing, so doctor and triage go on.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-store-down-'));
try {
  clearCredentialMemo();
  const chain = resolveProviderChain('triage', root, { provider: API, deps: { credentials: down, env: {} } });
  assert.deepEqual(chain, []);

  // Doctor's access lines say why each API route is unreachable and which variable works instead.
  const unavailable = Object.assign(new Error('store down'), { code: 'CREDENTIAL_STORE_UNAVAILABLE' });
  const checks = await accessChecks(root, {
    now: () => 1_000_000, env: {}, hasBinary: () => false,
    keySource: () => { throw unavailable; },
    spawn: async () => ({ code: 0, stdout: '', stderr: '', timedOut: false }),
  });
  const line = (id) => checks.find((c) => c.id === `access:${id}`)?.message ?? '';
  const hint = /unreachable \(system credential store unavailable; set NATIV_ANTHROPIC_API_KEY instead\)/;
  assert.match(line('claude-api'), hint);
  assert.match(line('gemini-api'), /set NATIV_GEMINI_API_KEY instead/);
  assert.doesNotMatch(line('claude-cli'), /credential store/);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

console.log('provider store down: ok');
