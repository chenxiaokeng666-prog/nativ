import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PROVIDER_IDS,
  PROVIDER_ROLES,
  providerFamily,
  normalizeProviderId,
  resolveProviderChain,
} from '../dist/providers/index.js';
import * as registry from '../dist/providers/registry.js';

assert.equal(PROVIDER_IDS.length, 7);
assert.equal(PROVIDER_ROLES.length, 8);
assert.equal(providerFamily('codex-cli'), 'openai');
assert.equal(providerFamily('gemini-api'), 'gemini');
assert.equal(providerFamily('antigravity-cli'), 'antigravity');
assert.equal(normalizeProviderId('antigravity-cli'), 'antigravity-cli');
assert.equal(normalizeProviderId('gemini'), 'gemini-api');
assert.equal(normalizeProviderId('nope'), null);
assert.equal('DEFAULT_CHAIN' in registry, false);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-registry-'));
const deps = { hasBinary: () => true, env: { GEMINI_API_KEY: 'x' } };
const ids = (config) => resolveProviderChain('pm', root, { config, deps }).map((p) => p.id);
assert.deepEqual(ids({ providers: { pm: 'gemini' } }), ['gemini-api']);
assert.deepEqual(ids({ providers: { pm: 'claude-cli', fallback: 'gemini-api' } }), ['claude-cli', 'gemini-api']);
assert.deepEqual(ids({}), ['claude-cli']);
assert.deepEqual(ids({ providers: { fallback: [] } }), ['claude-cli']);
console.log('provider registry tests passed');
