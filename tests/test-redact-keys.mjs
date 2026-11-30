import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { secretsToRedact } from '../dist/providers/redact-keys.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-redact-'));
fs.writeFileSync(path.join(dir, '.env'), 'OPENAI_API_KEY=fake-file-openai-value\n', 'utf8');

const env = {
  NATIV_ANTHROPIC_API_KEY: 'fake-nativ-anthropic-value',
  ANTHROPIC_API_KEY: 'fake-generic-anthropic-value',
  GOOGLE_API_KEY: 'fake-generic-google-value',
};
// A fake spawn keeps the store read away from this machine's real store.
const spawn = () => ({ status: 1, stdout: '', stderr: '' });
const secrets = secretsToRedact(dir, { env, platform: 'darwin', spawn });

for (const value of ['fake-nativ-anthropic-value', 'fake-generic-anthropic-value',
  'fake-file-openai-value', 'fake-generic-google-value']) {
  assert.ok(secrets.includes(value), `${value} must be masked`);
}
console.log('ok: nativ and generic key values are collected for masking');
fs.rmSync(dir, { recursive: true, force: true });
