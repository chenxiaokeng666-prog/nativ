import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { findGenericKeys, genericKeyMessage } = await import(
  pathToFileURL(path.join(repoRoot, 'dist', 'core', 'generic-key-check.js')).href
);
const FAKE = 'fake-secret-value-123';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'genkey-'));
fs.writeFileSync(path.join(root, '.env'), `OPENAI_API_KEY=${FAKE}\nGEMINI_API_KEY=\nOTHER=1\n`);
fs.writeFileSync(path.join(root, '.env.local'), `GOOGLE_API_KEY="${FAKE}"\n`);
fs.writeFileSync(path.join(root, '.env.example'), `ANTHROPIC_API_KEY=${FAKE}\n`);

const found = findGenericKeys(root, { ANTHROPIC_API_KEY: FAKE });
assert.deepEqual(found, [
  { name: 'ANTHROPIC_API_KEY', where: 'the environment' },
  { name: 'OPENAI_API_KEY', where: '.env' },
  { name: 'GOOGLE_API_KEY', where: '.env.local' },
]);
const msg = genericKeyMessage(found);
assert.ok(!msg.includes(FAKE) && !JSON.stringify(found).includes(FAKE));
assert.ok(msg.includes('OPENAI_API_KEY in .env is not used by nativ.'));
assert.ok(msg.endsWith("Set nativ's own key with NATIV_ANTHROPIC_API_KEY, NATIV_OPENAI_API_KEY or NATIV_GEMINI_API_KEY."));
assert.deepEqual(findGenericKeys(fs.mkdtempSync(path.join(os.tmpdir(), 'genkey-')), {}), []);
console.log('generic key check ok');
