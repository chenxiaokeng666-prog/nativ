// Credential guard: state keys denied for every agent and tool; NATIV_HOME not settable by plans, checks or shells.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { makeExternalProject } from './helpers/external-project.mjs';
import { resolveState } from '../src/modules/state/index.ts';
import { checkStateSecretAccess } from '../dist/core/enforcement.js';
import { credentialReadReason } from '../dist/core/credential-read-guard.js';
import { validateMasterPlanTask } from '../dist/scanner/types.js';
import { archiveMilestones, ArchiveRefusal } from '../dist/core/milestone-archive.js';
import { runHookCheck } from '../dist/commands/hook.js';

const tmpBase = fs.realpathSync(os.tmpdir());
process.env.GIT_CEILING_DIRECTORIES = tmpBase;
delete process.env.NATIV_ROLE;

// A test may set NATIV_HOME for its own process: state resolves through it.
const external = makeExternalProject();
process.env.NATIV_HOME = external.home;
const extLoc = resolveState(external.repo);
assert.ok(extLoc.stateDir.startsWith(external.home), 'a test sets NATIV_HOME for itself');

const legacyRepo = fs.mkdtempSync(path.join(tmpBase, 'cred-legacy-'));
fs.mkdirSync(path.join(legacyRepo, '.ai'));
fs.mkdirSync(path.join(legacyRepo, '.nativ'));
const legacyLoc = resolveState(legacyRepo);

function secretPaths(loc) {
  return [
    path.join(loc.settingsDir, 'x.local.json'),
    path.join(loc.settingsDir, 'c.pem'),
    path.join(loc.stateDir, 'a.key'),
    path.join(loc.stateDir, 'deep', 'dir', 'b.PEM'),
    path.join(loc.worktreesDir, 'task-1', 'k.key'),
  ];
}

const tools = ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash'];
const roles = [undefined, 'worker', 'architect', 'verifier', 'researcher', 'documenter'];
let denied = 0;
for (const [repo, loc] of [[external.repo, extLoc], [legacyRepo, legacyLoc]]) {
  for (const filePath of secretPaths(loc)) {
    for (const toolName of tools) {
      for (const mode of ['off', 'warn', 'block']) {
        for (const role of roles) {
          const res = checkStateSecretAccess({ filePath, toolName, cwd: repo, role, mode });
          assert.ok(res, `${toolName} ${filePath} ${mode} ${role} judged`);
          assert.equal(res.decision, 'deny', `${toolName} ${filePath} ${mode} ${role}`);
          denied += 1;
        }
      }
    }
  }
}
assert.equal(denied, 2 * 5 * tools.length * 3 * roles.length, 'every combination was checked');

// Plain state and ordinary files are not credentials.
const notSecret = [path.join(extLoc.stateDir, 'plan.json'), path.join(external.repo, 'src', 'a.ts')];
for (const filePath of notSecret) {
  const res = checkStateSecretAccess({ filePath, toolName: 'Read', cwd: external.repo, mode: 'block' });
  assert.equal(res, null, `${filePath} is not a credential`);
}

// Shell reads of the same files are denied, and ordinary commands pass.
for (const file of [...secretPaths(extLoc), ...secretPaths(legacyLoc)]) {
  for (const verb of ['cat', 'type', 'Get-Content', 'cp', 'head -n 1', 'grep x']) {
    assert.ok(credentialReadReason(`${verb} "${file}"`), `${verb} ${file}`);
  }
  assert.ok(credentialReadReason(`node -e "require('fs').readFileSync('${file.replace(/\\/g, '/')}')"`));
}
assert.ok(credentialReadReason('cat < /x/y/z.local.json'));
assert.equal(credentialReadReason('ls src'), null);
assert.equal(credentialReadReason('git status'), null);
assert.equal(credentialReadReason('cat README.md'), null);

// A shell may not set NATIV_HOME in any common form.
const homeSetters = [
  'NATIV_HOME=/tmp/x nativ status', 'export NATIV_HOME=/tmp/x', 'export NATIV_HOME="/tmp/x"',
  'set NATIV_HOME=C:\\x', 'setx NATIV_HOME C:\\x', '$env:NATIV_HOME = "C:\\x"',
  '$env:NATIV_HOME="C:\\x"; nativ status', 'Set-Item env:NATIV_HOME C:\\x',
  "[Environment]::SetEnvironmentVariable('NATIV_HOME','C:\\x')", 'env NATIV_HOME=/x nativ where',
  'cd a && NATIV_HOME=/x npm test', 'nativ task show x; export NATIV_HOME=/x',
  'process.env.NATIV_HOME = "/x"', 'node -e "process.env.NATIV_HOME=\'/x\'"',
  'declare -x NATIV_HOME=/x', 'nativ_home=1; NATIV_HOME = /x',
];
for (const command of homeSetters) {
  assert.match(credentialReadReason(command) ?? '', /NATIV_HOME/, command);
}

async function hook(payload) {
  let out = '';
  const input = Readable.from([JSON.stringify(payload)]);
  await runHookCheck(external.repo, { input, output: (t) => (out += t), mode: 'block' });
  return out ? JSON.parse(out) : null;
}
for (const tool_name of ['Bash', 'PowerShell']) {
  for (const command of ['export NATIV_HOME=/x', `cat ${secretPaths(extLoc)[0]}`]) {
    const out = await hook({ tool_name, tool_input: { command }, cwd: external.repo, session_id: 's' });
    assert.equal(out.hookSpecificOutput.permissionDecision, 'deny', `${tool_name}: ${command}`);
  }
}

// A plan task and a milestone check command may not set NATIV_HOME.
const task = {
  id: 'task-1', title: 't', description: 'd', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: 'npm test', notes: '',
};
assert.deepEqual(validateMasterPlanTask(task), [], 'a clean task validates');
for (const verificationCommand of ['NATIV_HOME=/x npm test', 'set NATIV_HOME=C:\\x && npm test']) {
  const errors = validateMasterPlanTask({ ...task, verificationCommand });
  assert.ok(errors.some((e) => /NATIV_HOME/.test(e)), verificationCommand);
}
const overrides = validateMasterPlanTask({ ...task, verificationCommand: 'NATIV_CI_OVERRIDE=1 x' });
assert.ok(overrides.length > 0, 'the older override is still refused');

const plan = {
  version: '1.0.0', projectName: 'fixture', overallStatus: 'in_progress',
  activeMilestoneId: 'm2', lastUpdated: '2026-01-01T00:00:00.000Z',
  milestones: [
    { id: 'm1', name: 'One', status: 'completed', tasks: [{ ...task, status: 'completed' }] },
    { id: 'm2', name: 'Two', status: 'in_progress', tasks: [{ ...task, id: 'task-2' }] },
  ],
};
fs.writeFileSync(path.join(legacyRepo, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
for (const check of ['NATIV_HOME=/x node -v', 'set NATIV_HOME=C:\\x && node -v']) {
  const request = { ids: ['m1'], summaries: { m1: 'done' }, check };
  await assert.rejects(
    archiveMilestones(legacyRepo, request),
    (err) => err instanceof ArchiveRefusal && /NATIV_HOME/.test(err.message),
    check,
  );
}

external.cleanup();
fs.rmSync(legacyRepo, { recursive: true, force: true });
console.log('test-state-credential-guard: ok');
