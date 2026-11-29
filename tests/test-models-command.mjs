import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildModelsReport, formatModelsReport } from '../dist/commands/models.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-models-'));
const deps = {
  now: () => 1_000_000,
  env: {},
  envFileNames: () => [],
  hasBinary: () => false,
  exists: () => false,
  home: root,
};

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
