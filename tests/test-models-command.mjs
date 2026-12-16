import './helpers/test-home.mjs';
import { assertNoStoreProgramStarted } from './helpers/empty-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildModelsReport, formatModelsReport } from '../dist/commands/models.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-models-'));
const deps = {
  now: () => 1_000_000,
  env: {},
  keySource: () => null,
  hasBinary: () => false,
  exists: () => false,
  home: root,
};

const KEY_VALUE = 'sk-ant-models-fake-value';
const keyDeps = {
  ...deps,
  env: { NATIV_ANTHROPIC_API_KEY: KEY_VALUE },
  keySource: (provider, d) => {
    if (d.env.NATIV_ANTHROPIC_API_KEY && provider === 'claude-api') return 'nativ environment variable';
    if (provider === 'openai-api') return 'system credential store';
    if (provider === 'gemini-api') {
      throw Object.assign(new Error('down'), { code: 'CREDENTIAL_STORE_UNAVAILABLE' });
    }
    return null;
  },
  // Offline: no request leaves the test run.
  fetch: async () => { throw new Error('offline'); },
};
const keyReport = await buildModelsReport(root, { refresh: true, deps: keyDeps });
const keyText = formatModelsReport(keyReport);
assert.match(keyText, /key NATIV_ANTHROPIC_API_KEY found in nativ environment variable/);
assert.match(keyText, /key saved in system credential store/);
assert.match(keyText, /system credential store unavailable; set NATIV_GEMINI_API_KEY instead/);
assert.equal(keyText.includes(KEY_VALUE), false);
assert.equal(JSON.stringify(keyReport).includes(KEY_VALUE), false);

const report = await buildModelsReport(root, { refresh: true, deps });
assert.ok(Object.keys(report.providers).length > 0);
for (const list of Object.values(report.providers)) {
  assert.notEqual(list.access.state, 'connected');
}
assert.ok(report.roles.worker);
assert.ok(report.issues.length > 0);
assert.ok(report.issues.every((i) => i.message && 'fallback' in i));

const text = formatModelsReport(report);
assert.match(text, /Providers/);
assert.match(text, /Roles/);
assert.match(formatModelsReport({ providers: { x: { access: { state: 'connected' }, models: [], listError: 'NO_CREDENTIALS - bad' } }, roles: {}, issues: [] }), /could not list models: NO_CREDENTIALS/);
assert.match(text, /not installed|signed out/);
assert.match(text, /You can't use|can't run/);
assert.ok(JSON.parse(JSON.stringify(report)).issues.length === report.issues.length);
console.log('models command ok');
assertNoStoreProgramStarted('test-models-command.mjs');
