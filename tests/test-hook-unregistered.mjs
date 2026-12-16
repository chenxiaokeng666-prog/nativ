import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'unreg-'));
const home = path.join(tmp, 'home');
fs.mkdirSync(home, { recursive: true });
process.env.NATIV_HOME = home;
const { runHookCheck } = await import('../dist/commands/hook.js');
const { registerProject, ensureProjectId } = await import('../dist/modules/state/index.js');

async function hook(cwd, payload) {
  let out = '';
  const input = Readable.from([JSON.stringify({ ...payload, cwd })]);
  await runHookCheck(cwd, { input, output: (t) => (out += t), mode: 'block' });
  return out ? JSON.parse(out) : null;
}
const list = (d) => fs.readdirSync(d, { recursive: true }).sort().join('|');
const decision = (o) => o?.hookSpecificOutput?.permissionDecision;
const store = { tool_name: 'Bash', tool_input: { command: 'cmdkey /list' } };

// Not a project: quiet, no files, fast.
const plain = path.join(tmp, 'plain');
fs.mkdirSync(plain);
const before = list(tmp);
const calls = [
  { tool_name: 'Write', tool_input: { file_path: path.join(plain, 'a.txt'), content: 'x' } },
  { tool_name: 'Bash', tool_input: { command: 'ls' } },
  { tool_name: 'Read', tool_input: { file_path: path.join(plain, 'a.txt') } },
  { tool_name: 'WebSearch', tool_input: { query: 'hello' } },
];
const t0 = process.hrtime.bigint();
for (const p of calls) assert.equal(await hook(plain, p), null, `${p.tool_name} is silent`);
const ms = Number(process.hrtime.bigint() - t0) / 1e6;
assert.ok(ms < 1500, `four quiet calls took ${ms}ms`);
assert.equal(list(tmp), before, 'no files created outside a project');

// Secret files stay denied outside a project; examples and ordinary files pass.
for (const name of ['.env', 'a.pem', 'b.key']) {
  const file = path.join(plain, name);
  for (const p of [{ tool_name: 'Write', tool_input: { file_path: file, content: 'x' } },
    { tool_name: 'Edit', tool_input: { file_path: file } }, { tool_name: 'Read', tool_input: { file_path: file } }]) {
    assert.equal(decision(await hook(plain, p)), 'deny', `${p.tool_name} ${name} is denied`);
  }
}
const sample = { tool_name: 'Read', tool_input: { file_path: path.join(plain, '.env.example') } };
assert.equal(await hook(plain, sample), null, '.env.example is allowed');
assert.equal(await hook(plain, calls[0]), null, 'an ordinary file is allowed');
assert.equal(list(tmp), before, 'secret checks create no files');

// A plain git repo with no id is also quiet.
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
const repoBefore = list(repo);
assert.equal(await hook(repo, calls[0]), null);
assert.equal(list(repo), repoBefore, 'a git repo without an id gets no files');

// A PM-only command in an unmanaged folder is denied and mints nothing.
const pmCall = { tool_name: 'Bash', tool_input: { command: 'nativ task answer task-1 yes' } };
const beforePm = list(tmp);
const pmOut = await hook(repo, pmCall);
assert.equal(decision(pmOut), 'deny');
assert.match(pmOut.hookSpecificOutput.permissionDecisionReason, /Run nativ init first/);
assert.equal(list(tmp), beforePm, 'no grant or folder is created');

// The credential-store denial still holds outside a project.
assert.equal(decision(await hook(plain, store)), 'deny');

// Legacy project: the state-shell and credential denials still fire.
const legacy = path.join(tmp, 'legacy');
const stateDir = path.join(legacy, '.ai');
fs.mkdirSync(stateDir, { recursive: true });
const shell = { tool_name: 'Bash', tool_input: { command: `rm ${stateDir}/x.json` } };
assert.equal(decision(await hook(legacy, shell)), 'deny');
assert.equal(decision(await hook(legacy, store)), 'deny');

// Registered external project: the same denials fire.
const ext = path.join(tmp, 'ext');
fs.mkdirSync(ext);
assert.equal(spawnSync('git', ['init', '-q'], { cwd: ext }).status, 0);
const id = ensureProjectId(ext);
registerProject(home, id, ext);
assert.equal(decision(await hook(ext, store)), 'deny');
const keyFile = path.join(home, 'projects', id, 'local', 'api.key');
assert.equal(decision(await hook(ext, { tool_name: 'Read', tool_input: { file_path: keyFile } })), 'deny');
console.log('hook unregistered ok');
