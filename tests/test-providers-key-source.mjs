import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { handleProviders } from '../dist/server/routes/settings-routes.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-keysrc-'));
const SECRET = 'sk-test-secret-value';

// Everything is injected: no real CLI, network, env key or credential store is touched.
const sources = {
  'claude-api': 'nativ environment variable',
  'openai-api': 'system credential store',
  'gemini-api': null,
};
const deps = {
  env: {},
  spawn: async () => ({ code: 1, stdout: '', stderr: '', notFound: true }),
  fetch: async () => ({ ok: false, status: 500, json: async () => ({}), text: async () => '' }),
  keySource: (id) => sources[id],
};

try {
  const { providers } = await handleProviders(root, false, deps);
  const byId = Object.fromEntries(providers.map((p) => [p.id, p]));
  assert.equal(byId['claude-api'].keySource, 'environment');
  assert.equal(byId['openai-api'].keySource, 'store');
  assert.equal(byId['gemini-api'].keySource, undefined);
  assert.equal(byId['claude-cli'].keySource, undefined);
  assert.ok(!JSON.stringify(providers).includes(SECRET));

  const unavailable = {
    ...deps,
    keySource: () => {
      throw Object.assign(new Error('store down'), { code: 'CREDENTIAL_STORE_UNAVAILABLE' });
    },
  };
  const down = await handleProviders(root, true, unavailable);
  assert.ok(down.providers.every((p) => p.keySource === undefined));
  console.log('providers key source: ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
