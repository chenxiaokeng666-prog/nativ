// The state guard judges every project in the nativ home by absolute prefix, whatever the cwd.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { makeExternalProject } from './helpers/external-project.mjs';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
delete process.env.NATIV_ROLE;

// Two projects share one temp home; the home is set in this process, never in a shell.
const a = makeExternalProject();
const b = makeExternalProject({ home: a.home });
process.env.NATIV_HOME = a.home;
const { checkWrite, checkStateSecretAccess, stateShellWriteReason } = await import('../dist/core/enforcement.js');
const { runHookCheck } = await import('../dist/commands/hook.js');
const { resolveState, statePath } = await import('../dist/modules/state/index.js');

const locA = resolveState(a.repo);
const locB = resolveState(b.repo);
assert.equal(locB.mode, 'external');
const bSecret = path.join(locB.settingsDir, 'x.local.json');
const bSettings = statePath(locB, 'config');
const bPlan = statePath(locB, 'plan');
const bKey = path.join(locB.worktreesDir, 'deploy.pem');
const aPlan = statePath(locA, 'plan');
const aRecord = statePath(locA, 'context');
const stranger = fs.mkdtempSync(path.join(os.tmpdir(), 'stranger-'));

const write = (cwd, filePath, role, mode = 'block') =>
  checkWrite({ filePath, toolName: 'Write', cwd, role, mode }).decision;
const read = (cwd, filePath) => checkStateSecretAccess({ filePath, toolName: 'Read', cwd, mode: 'block' });

// Another project's credentials: denied for read and write, every role, from any cwd.
for (const cwd of [stranger, a.repo]) {
  for (const target of [bSecret, bKey]) {
    assert.ok(read(cwd, target), `read of ${target} from ${cwd} is denied`);
    for (const role of ['worker', 'architect']) {
      for (const mode of ['block', 'warn', 'off']) {
        assert.equal(write(cwd, target, role, mode), 'deny', `${role}/${mode} write of ${target}`);
      }
    }
  }
}

// Settings and plan of another project: writes denied, even for an architect.
for (const cwd of [stranger, a.repo]) {
  for (const role of ['worker', 'architect']) {
    assert.equal(write(cwd, bSettings, role, 'warn'), 'deny', `settings from ${cwd} as ${role}`);
    assert.equal(write(cwd, bPlan, role, 'warn'), 'deny', `plan from ${cwd} as ${role}`);
  }
}

// The project's own architect keeps the ask; its own non-secret reads pass.
assert.equal(write(a.repo, aPlan, 'architect', 'block'), 'ask');
assert.equal(read(a.repo, aPlan), null);
assert.equal(read(a.repo, aRecord), null);
assert.equal(read(stranger, bPlan), null, 'a plan read is not a credential read');

// Ordinary project files still pass.
fs.writeFileSync(path.join(a.repo, 'notes.txt'), 'x');
assert.equal(read(a.repo, path.join(a.repo, 'notes.txt')), null);
assert.equal(write(a.repo, path.join(a.repo, 'notes.txt'), 'worker', 'off'), 'allow');
assert.equal(read(stranger, path.join(stranger, 'file.txt')), null);

// Shell writes into any project folder of the home.
const fwd = locB.stateDir.replace(/\\/g, '/');
for (const cwd of [stranger, a.repo]) {
  assert.ok(stateShellWriteReason(`echo x > "${fwd}/master_plan.json"`, cwd), 'redirect');
  assert.ok(stateShellWriteReason(`rm -f ${fwd}/local/config.json`, cwd), 'rm');
}
assert.equal(stateShellWriteReason(`cat ${fwd}/master_plan.json`, a.repo), null, 'plain read');

// The hook answers the same from a folder that is not a project, and from project A.
async function hook(cwd, tool, input) {
  let out = '';
  const stdin = Readable.from([JSON.stringify({ tool_name: tool, tool_input: input, cwd })]);
  await runHookCheck(cwd, { input: stdin, output: (t) => (out += t), mode: 'block' });
  return out ? JSON.parse(out).hookSpecificOutput?.permissionDecision ?? 'allow' : 'allow';
}
for (const cwd of [stranger, a.repo]) {
  assert.equal(await hook(cwd, 'Read', { file_path: bSecret }), 'deny', `hook read secret ${cwd}`);
  assert.equal(await hook(cwd, 'Write', { file_path: bSecret, content: 'x' }), 'deny', 'hook write secret');
  assert.equal(await hook(cwd, 'Write', { file_path: bSettings, content: 'x' }), 'deny', 'hook write settings');
  assert.equal(await hook(cwd, 'Write', { file_path: bPlan, content: 'x' }), 'deny', 'hook write plan');
  const cmd = `echo x > "${fwd}/master_plan.json"`;
  assert.equal(await hook(cwd, 'Bash', { command: cmd }), 'deny', 'hook shell write');
}
assert.equal(await hook(stranger, 'Read', { file_path: path.join(stranger, 'f.txt') }), 'allow');
assert.equal(await hook(a.repo, 'Read', { file_path: path.join(a.repo, 'notes.txt') }), 'allow');
assert.equal(await hook(stranger, 'Read', { file_path: bPlan }), 'allow', 'plain read stays quiet');

for (const dir of [a.tmp, b.tmp, stranger]) fs.rmSync(dir, { recursive: true, force: true });
console.log('state guard home-wide tests passed');
