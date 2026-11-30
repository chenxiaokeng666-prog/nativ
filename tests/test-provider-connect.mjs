import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { connect } from '../dist/providers/connect.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-connect-'));
const KEY = 'fake-key-value-12345';
const spawn = async () => ({ code: 0, stdout: '{"loggedIn":true} CLI-OUT', stderr: '', timedOut: false });
const base = { spawn, hasBinary: () => true, env: {}, envFileSources: () => ({}), refuse: () => false };

const refused = await connect(root, 'openai-api', { apiKey: KEY }, { ...base, refuse: () => true });
assert.equal(refused.state, 'failed');
assert.ok(!fs.existsSync(path.join(root, '.env')));

const sources = () => (fs.existsSync(path.join(root, '.env')) ? { OPENAI_API_KEY: '.env' } : {});
const ok = await connect(root, 'openai-api', { apiKey: KEY }, { ...base, envFileSources: sources });
assert.equal(ok.state, 'connected');
assert.equal(ok.access.state, 'connected');
assert.ok(Array.isArray(ok.models));
assert.ok(!JSON.stringify(ok).includes(KEY));

const noKey = await connect(root, 'claude-api', {}, base);
assert.equal(noKey.state, 'failed');
assert.deepEqual(noKey.models, []);

try {
  await connect(root, 'gemini-api', { apiKey: 'bad value' }, base);
  assert.fail('expected throw');
} catch (err) {
  assert.ok(!String(err.message).includes('bad value'));
}

const cli = await connect(root, 'claude-cli', {}, { ...base, envFileSources: () => ({}) });
assert.equal(cli.state, 'connected');
assert.ok(!JSON.stringify(cli).includes('CLI-OUT'));
console.log('provider connect ok');

const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-connect-fail-'));
const envFile = path.join(root2, '.env');
const cacheFile = path.join(root2, '.nativ', 'provider-state.json');
const OLD = 'old-fake-key-999';
const prior = `A=1\r\nOPENAI_API_KEY=${OLD}\r\n`;
fs.writeFileSync(envFile, prior);
fs.mkdirSync(path.dirname(cacheFile));
fs.writeFileSync(cacheFile, '{"keep":true}');
const failed = await connect(root2, 'openai-api', { apiKey: KEY }, { ...base, envFileSources: () => ({}) });
assert.equal(failed.state, 'failed');
assert.equal(fs.readFileSync(envFile, 'utf8'), prior);
assert.equal(fs.readFileSync(cacheFile, 'utf8'), '{"keep":true}');
assert.ok(!JSON.stringify(failed).includes(KEY) && !JSON.stringify(failed).includes(OLD));
fs.rmSync(envFile);
fs.rmSync(cacheFile);
await connect(root2, 'openai-api', { apiKey: KEY }, { ...base, envFileSources: () => ({}) });
assert.ok(!fs.existsSync(envFile) && !fs.existsSync(cacheFile));
console.log('failed connect restores ok');
