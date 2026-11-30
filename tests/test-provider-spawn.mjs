import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultSpawn, findOnPath } from '../dist/providers/spawn.js';

const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-spawn-'));
fs.writeFileSync(path.join(bin, 'fakecli.CMD'), '@echo off\n');
fs.writeFileSync(path.join(bin, 'plainrun'), '#!/bin/sh\n');

// Windows: PATHEXT extensions are tried, and the match is a real file.
assert.equal(findOnPath('fakecli', { PATH: bin, PATHEXT: '.EXE;.CMD' }, 'win32'), path.join(bin, 'fakecli.CMD'));
assert.equal(findOnPath('fakecli', { Path: bin, PATHEXT: '.CMD' }, 'win32'), path.join(bin, 'fakecli.CMD'));
assert.equal(findOnPath('fakecli', { PATH: bin }, 'linux'), null);
// POSIX PATH uses ':', which a Windows drive path also contains, so only run this off Windows.
if (process.platform !== 'win32') {
  assert.equal(findOnPath('plainrun', { PATH: bin }, 'linux'), path.join(bin, 'plainrun'));
}
assert.equal(findOnPath('nothere', { PATH: bin }, 'win32'), null);

// A command that is not on PATH reports notFound and never starts a process.
const missing = await defaultSpawn('nativ-no-such-cli', [], {
  cwd: bin,
  env: { PATH: bin },
  input: '',
  timeoutMs: 5_000,
});
assert.equal(missing.notFound, true);
assert.equal(missing.code, null);
assert.equal(missing.timedOut, false);

// An abort stops a long-running child and the spawn resolves once it exits.
const controller = new AbortController();
const nodeName = path.basename(process.execPath, path.extname(process.execPath));
const nodeEnv = { PATH: path.dirname(process.execPath), PATHEXT: '.EXE;.CMD;.COM;.BAT' };
const started = Date.now();
const pending = defaultSpawn(nodeName, ['-e', 'setTimeout(()=>{},60000)'], {
  cwd: bin, env: nodeEnv, input: '', timeoutMs: 30_000, signal: controller.signal,
});
setTimeout(() => controller.abort(), 200);
const stopped = await pending;
assert.equal(stopped.timedOut, false);
assert.equal(stopped.notFound, undefined);
assert.ok(Date.now() - started < 20_000);

// A child gets none of the provider keys, while PATH lookup still works.
const keys = ['NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY',
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'CODEX_API_KEY'];
const keyEnv = { ...nodeEnv, KEEP_ME: 'yes' };
for (const key of keys) keyEnv[key] = 'secret';
const printed = await defaultSpawn(
  nodeName,
  ['-e', 'console.log(JSON.stringify(Object.keys(process.env)))'],
  { cwd: bin, env: keyEnv, input: '', timeoutMs: 20_000 },
);
const seen = JSON.parse(printed.stdout.trim()).map((k) => k.toUpperCase());
for (const key of keys) assert.ok(!seen.includes(key), key + ' leaked');
assert.ok(seen.includes('KEEP_ME'));

fs.rmSync(bin, { recursive: true, force: true });
console.log('provider-spawn ok');
