import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { writeApiKey } = await import(
  pathToFileURL(path.join(repoRoot, 'dist', 'core', 'env-key-writer.js')).href
);
const FAKE = 'fake-secret-value-123';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'envkey-'));
const envFile = path.join(root, '.env');

const res = writeApiKey(root, 'claude-api', FAKE);
assert.deepEqual(res, { variable: 'ANTHROPIC_API_KEY', present: true });
assert.ok(!JSON.stringify(res).includes(FAKE));
assert.equal(fs.readFileSync(envFile, 'utf8'), `ANTHROPIC_API_KEY=${FAKE}\n`);

const original = '# note\r\nFOO=bar\r\n\r\nOPENAI_API_KEY=old\r\nLAST=1';
fs.writeFileSync(envFile, original);
writeApiKey(root, 'openai-api', FAKE);
assert.equal(fs.readFileSync(envFile, 'utf8'), original.replace('=old', `=${FAKE}`));
writeApiKey(root, 'gemini-api', FAKE);
assert.equal(
  fs.readFileSync(envFile, 'utf8'),
  original.replace('=old', `=${FAKE}`) + `\r\nGEMINI_API_KEY=${FAKE}\r\n`,
);
assert.deepEqual(fs.readdirSync(root), ['.env']);

for (const bad of [`a\nb${FAKE}`, `x"${FAKE}`, `x'${FAKE}`, '', `a b${FAKE}`]) {
  assert.throws(() => writeApiKey(root, 'claude-api', bad), (e) => {
    assert.ok(!e.message.includes(FAKE));
    return /INVALID_KEY_VALUE/.test(e.message);
  });
}
assert.throws(() => writeApiKey(root, 'EVIL_VAR', FAKE), (e) => !e.message.includes(FAKE));
assert.throws(() => writeApiKey(root, '__proto__', FAKE), /UNKNOWN_PROVIDER/);

const missing = path.join(root, 'nope');
assert.throws(() => writeApiKey(missing, 'claude-api', FAKE), (e) => !e.message.includes(FAKE));
fs.rmSync(root, { recursive: true, force: true });
console.log('env-key-writer tests passed');

{
  const { writeApiKeyUndoable } = await import(
    pathToFileURL(path.join(repoRoot, 'dist', 'core', 'env-key-writer.js')).href
  );
  const r2 = fs.mkdtempSync(path.join(os.tmpdir(), 'envkey-undo-'));
  const f2 = path.join(r2, '.env');
  const prev = 'X=1\r\nOPENAI_API_KEY=old-fake\r\nZ=2';
  fs.writeFileSync(f2, prev);
  const { result, undo } = writeApiKeyUndoable(r2, 'openai-api', FAKE);
  assert.ok(!JSON.stringify(result).includes(FAKE));
  undo();
  assert.equal(fs.readFileSync(f2, 'utf8'), prev);
  fs.rmSync(f2);
  const again = writeApiKeyUndoable(r2, 'openai-api', FAKE);
  again.undo();
  assert.ok(!fs.existsSync(f2));
}
