import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkWebCall } from '../dist/core/web-guard.js';
import { runHookCheck } from '../dist/commands/hook.js';
import { Readable } from 'node:stream';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-'));
const proj = path.join(root, 'acme-widget-app');
fs.mkdirSync(path.join(proj, 'src', 'core'), { recursive: true });
fs.mkdirSync(path.join(proj, '.ai'));
fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: '@zeta/orbitron' }));
fs.writeFileSync(path.join(proj, 'src', 'core', 'ledger.ts'), 'x');
const git = (...a) => execFileSync('git', a, { cwd: proj, stdio: 'ignore' });
git('init');
git('remote', 'add', 'origin', 'https://github.com/zorbco/gadgetry.git');
git('add', '-A');

const search = (query) => checkWebCall(proj, 'WebSearch', { query });
const fetchUrl = (url) => checkWebCall(proj, 'WebFetch', { url });
const check = (r) => (r.allow ? 'allow' : r.check);

// secret
assert.equal(check(search('password=hunter2hunter2 login')), 'secret');
assert.equal(check(search('ghp_' + 'a'.repeat(36))), 'secret');
assert.equal(check(fetchUrl('https://x.com/?k=sk-' + 'a'.repeat(30))), 'secret');
// length
assert.equal(check(search('a b\nc')), 'length');
assert.equal(check(search('word '.repeat(70))), 'length');
assert.equal(check(fetchUrl('https://example.com/' + 'a'.repeat(500))), 'length');
// identity
assert.equal(check(search('orbitron crash')), 'identity');
assert.equal(check(search('ORBITRON crash')), 'identity');
assert.equal(check(search('@zeta/orbitron')), 'identity');
assert.equal(check(search('gadgetry bug')), 'identity');
assert.equal(check(search('acme-widget-app error')), 'identity');
assert.equal(check(fetchUrl('https://example.com/search?q=Orbitron')), 'identity');
assert.equal(check(search('orbitrons are fine')), 'allow');
// path
assert.equal(check(search('error in src/core/ledger.ts')), 'path');
assert.equal(check(search('error in src\\core\\ledger.ts')), 'path');
assert.equal(check(search('look at src/core folder')), 'path');
assert.equal(check(search('C:\\Windows\\System32 crash')), 'path');
assert.equal(check(search('open /Users/bob/x')), 'path');
assert.equal(check(fetchUrl('https://example.com/src%2Fcore%2Fledger.ts')), 'path');
assert.equal(check(search('react/jsx-runtime error')), 'allow');
// host
for (const u of ['http://localhost:3000/', 'http://127.0.0.1/', 'http://10.1.2.3/', 'http://192.168.1.5/',
  'http://172.20.0.1/', 'https://nas.local/', 'https://wiki.internal/', 'https://intranet/',
  'https://box.lan/', 'ftp://example.com/', 'file:///etc/hosts', 'http://[::1]/', 'not a url']) {
  assert.equal(check(fetchUrl(u)), 'host', u);
}
// public hosts with private-looking words
for (const u of ['https://local.example.com/', 'https://internal-tools.com/docs', 'https://10.example.com/',
  'https://localhost.example.org/', 'https://nodejs.org/api/fs.html']) {
  assert.equal(check(fetchUrl(u)), 'allow', u);
}
assert.equal(check(search('node fs.readFile ENOENT error')), 'allow');
// messages carry the check and no query
const denied = search('orbitron secretsauce');
assert.match(denied.message, /\(identity\)/);
assert.ok(!denied.message.includes('secretsauce'));
// other tools and a missing field are not judged
assert.equal(check(checkWebCall(proj, 'Read', { query: 'orbitron' })), 'allow');
assert.equal(check(checkWebCall(proj, 'WebSearch', {})), 'allow');

// hook path: always denies, records no query text
async function hook(payload) {
  let out = '';
  await runHookCheck(proj, { input: Readable.from([JSON.stringify(payload)]), output: (t) => { out += t; }, mode: 'off' });
  return out ? JSON.parse(out) : null;
}
const secretQuery = 'orbitron zzqq-unique-query';
const out = await hook({ tool_name: 'WebSearch', tool_input: { query: secretQuery }, cwd: proj, session_id: 's1' });
assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
assert.equal(await hook({ tool_name: 'WebSearch', tool_input: { query: 'vite ESM error' }, cwd: proj }), null);
const dir = path.join(proj, '.nativ', 'events');
const logs = fs.readdirSync(dir).map((f) => path.join(dir, f));
const body = logs.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
assert.ok(body.includes('web_leak'), 'violation event recorded');
assert.ok(!body.includes('zzqq-unique-query'), 'query never stored');

// webGuard off
fs.mkdirSync(path.join(proj, '.nativ'), { recursive: true });
fs.writeFileSync(path.join(proj, '.nativ', 'config.json'), JSON.stringify({ webGuard: 'off' }));
assert.equal(check(search('orbitron')), 'allow');
// allowTerms and extraTerms
fs.writeFileSync(path.join(proj, '.nativ', 'config.json'),
  JSON.stringify({ webGuard: { allowTerms: ['orbitron'], extraTerms: ['codename-x'] } }));
assert.equal(check(search('orbitron')), 'allow');
assert.equal(check(search('codename-x')), 'identity');

// git failing falls back to the file system under the project root
const failing = { git: () => null };
const viaFs = (query) => check(checkWebCall(proj, 'WebSearch', { query }, failing));
assert.equal(viaFs('why does src/core/ledger.ts fail'), 'path');
assert.equal(viaFs('why does ../src/core/ledger.ts fail'), 'allow');
assert.equal(viaFs('lodash/merge usage'), 'allow');

fs.rmSync(root, { recursive: true, force: true });
console.log('web guard ok');
