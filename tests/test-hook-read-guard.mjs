// Hook check judges reads: state credentials are denied for read tools, every role and CLI dialect.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';
import { makeExternalProject } from './helpers/external-project.mjs';
import { resolveState } from '../src/modules/state/index.ts';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
delete process.env.NATIV_ROLE;
process.env.GIT_CEILING_DIRECTORIES = fs.realpathSync(os.tmpdir());

const external = makeExternalProject();
process.env.NATIV_HOME = external.home;
const legacy = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'read-legacy-'));
fs.mkdirSync(path.join(legacy, '.ai'));
fs.mkdirSync(path.join(legacy, '.nativ'));
const cli = path.resolve('bin', 'cli.js');

// The matrix runs in-process; a few calls below go through the real command.
async function inProcess(dialect, repo, payload, role) {
  let out = '';
  await runHookCheck(repo, {
    cli: dialect, role, input: Readable.from([JSON.stringify(payload)]), output: (t) => { out += t; },
  });
  return out.trim();
}

function run(dialect, repo, payload, role) {
  const env = { ...process.env };
  delete env.NATIV_ROLE;
  if (role) env.NATIV_ROLE = role;
  const res = spawnSync(process.execPath, [cli, 'hook', 'check', '--cli', dialect],
    { cwd: repo, input: JSON.stringify(payload), env, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout.trim();
}

const readTools = {
  claude: [['Read', 'file_path'], ['Grep', 'path'], ['Glob', 'path']],
  gemini: [['read_file', 'file_path'], ['read_many_files', 'paths'], ['glob', 'dir_path'],
    ['grep_search', 'dir_path'], ['list_directory', 'dir_path']],
  antigravity: [['view_file', 'AbsolutePath'], ['grep_search', 'SearchPath'],
    ['find_by_name', 'SearchDirectory'], ['list_dir', 'DirectoryPath']],
};
const events = { claude: 'PreToolUse', gemini: 'BeforeTool', antigravity: 'PreToolUse' };

function payloadFor(dialect, repo, tool, key, target) {
  const value = key === 'paths' ? [target] : target;
  if (dialect === 'antigravity') {
    return { hookEventName: events[dialect], cwd: repo, toolCall: { name: tool, args: { [key]: value } } };
  }
  return { hook_event_name: events[dialect], cwd: repo, tool_name: tool, tool_input: { [key]: value } };
}

const roles = [undefined, 'architect', 'worker', 'verifier', 'explorer', 'researcher', 'documenter'];
let denies = 0;
for (const repo of [external.repo, legacy]) {
  const loc = resolveState(repo);
  const secrets = [path.join(loc.settingsDir, 'x.local.json'), path.join(loc.stateDir, 'k.key'),
    path.join(loc.stateDir, 'deep', 'c.pem')];
  for (const dialect of Object.keys(readTools)) {
    for (const [i, [tool, key]] of readTools[dialect].entries()) {
      // Every role runs on each dialect's first tool; the other tools run as worker.
      for (const role of i === 0 ? roles : ['worker']) {
        for (const secret of role === 'worker' && i > 0 ? secrets.slice(0, 2) : secrets.slice(0, 1)) {
          const out = await inProcess(dialect, repo, payloadFor(dialect, repo, tool, key, secret), role);
          assert.match(out, /deny/, `${dialect} ${tool} ${role} ${secret}`);
          denies += 1;
        }
      }
    }
  }
}
assert.ok(denies > 0, 'denials were checked');

// Real command, one call per dialect: a secret is denied, a plain file passes.
for (const dialect of Object.keys(readTools)) {
  const [tool, key] = readTools[dialect][0];
  const secret = path.join(resolveState(external.repo).settingsDir, 'x.local.json');
  assert.match(run(dialect, external.repo, payloadFor(dialect, external.repo, tool, key, secret), 'worker'), /deny/);
  const plainFile = path.join(external.repo, 'src', 'a.ts');
  const plainOut = run(dialect, external.repo, payloadFor(dialect, external.repo, tool, key, plainFile), 'worker');
  assert.doesNotMatch(plainOut, /deny|ask/);
}

// A glob under the settings folder is judged by its pattern too.
const loc = resolveState(external.repo);
const globbed = { hook_event_name: 'PreToolUse', cwd: external.repo, tool_name: 'Glob',
  tool_input: { path: loc.settingsDir, pattern: '*.local.json' } };
assert.match(run('claude', external.repo, globbed, 'worker'), /deny/);

// Plain files and ordinary state still pass, and read tools never raise write-scope answers.
const plain = [path.join(external.repo, 'src', 'a.ts'), path.join(loc.stateDir, 'plan.json')];
for (const dialect of Object.keys(readTools)) {
  for (const [tool, key] of readTools[dialect]) {
    for (const target of plain) {
      for (const role of ['worker']) {
        const out = await inProcess(dialect, external.repo, payloadFor(dialect, external.repo, tool, key, target), role);
        assert.doesNotMatch(out, /deny|ask/, `${dialect} ${tool} ${target}`);
      }
    }
  }
}

external.cleanup();
fs.rmSync(legacy, { recursive: true, force: true });
console.log('hook read guard ok');
