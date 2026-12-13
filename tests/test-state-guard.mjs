// State folder guard: absolute-path protection, the ask answer, and its per-CLI format.
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';
import { resolveState, statePath } from '../src/modules/state/index.ts';
import fs from 'node:fs';
import {
  checkWrite, evaluateHookPayload, stateShellWriteReason, worktreeTaskId, worktreeTaskFromPath,
} from '../dist/core/enforcement.js';
import { formatHookAnswer } from '../dist/core/hooks/dialect.js';

const project = makeExternalProject();
process.env.NATIV_HOME = project.home;
delete process.env.NATIV_ROLE;
const loc = resolveState(project.repo);
const plan = statePath(loc, 'plan');
const settings = statePath(loc, 'config');
const secret = path.join(loc.settingsDir, 'x.local.json');
const check = (filePath, role, mode) =>
  checkWrite({ filePath, toolName: 'Write', cwd: project.repo, role, mode });

// Outside the project, by absolute path.
assert.equal(check(plan, 'worker', 'block').decision, 'deny');
assert.equal(check(plan, 'worker', 'warn').decision, 'ask', 'warn mode asks, never silently allows');
assert.equal(check(plan, 'architect', 'block').decision, 'ask');
for (const role of ['worker', 'architect']) {
  assert.equal(check(settings, role, 'warn').decision, 'deny', `settings denied for ${role}`);
  assert.equal(check(secret, role, 'warn').decision, 'deny', `secret denied for ${role}`);
}

// The in-tree folders stay protected after migration.
const inTree = path.join(project.repo, '.ai', 'master_plan.json');
assert.equal(check(inTree, 'worker', 'block').decision, 'deny');
assert.equal(check(path.join(project.repo, '.nativ', 'config.json'), 'architect', 'block').decision, 'deny');

// An ask from the evaluator reaches every CLI as ask or deny, never allow.
const payload = { tool_name: 'Write', tool_input: { file_path: plan }, cwd: project.repo };
const { output } = evaluateHookPayload(payload, { mode: 'block', role: 'architect' });
assert.equal(output.hookSpecificOutput.permissionDecision, 'ask');
const reason = output.hookSpecificOutput.permissionDecisionReason;
const ask = { kind: 'ask', reason };
const parse = (dialect) => JSON.parse(formatHookAnswer(dialect, ask));
assert.equal(parse('claude').hookSpecificOutput.permissionDecision, 'ask');
assert.equal(parse('antigravity').decision, 'ask');
assert.equal(parse('gemini').decision, 'deny');
assert.equal(parse('codex').hookSpecificOutput.permissionDecision, 'deny');
for (const dialect of ['claude', 'antigravity', 'gemini', 'codex']) {
  const text = formatHookAnswer(dialect, ask);
  assert.ok(text && JSON.stringify(JSON.parse(text)).includes(JSON.stringify(reason).slice(1, -1)),
    `${dialect} carries the reason`);
  assert.ok(!text.includes('auto_approve') && !text.includes('"allow"'), `${dialect} never allows`);
}

// A shell write into the state folder is denied by a text pattern, for every role.
const shell = (command) => stateShellWriteReason(command, project.repo);
const fwd = loc.stateDir.replace(/\\/g, '/');
assert.ok(shell(`echo x > "${fwd}/master_plan.json"`), 'redirect denied');
assert.ok(shell(`cp evil.json ${fwd}/master_plan.json`), 'cp denied');
assert.ok(shell(`rm -f ${loc.settingsDir}/config.json`), 'rm denied');
assert.equal(shell(`cat ${fwd}/master_plan.json`), null, 'a plain read is not a write');
// Recorded residual risk: this is a text check, so a path built from variables is not caught.
assert.equal(shell('D=$HOME; echo x > "$D/p/master_plan.json"'), null, 'residual risk: obfuscated path evades');
const parts = fwd.split('/');
const built = `A=${parts.slice(0, -1).join('/')}; B=${parts.at(-1)}; echo x > "$A/$B/plan"`;
assert.equal(shell(built), null, 'residual risk: path built from variables evades the pattern check');

// Worktree markers resolve in both layouts.
const externalWt = path.join(loc.worktreesDir, 'task-t7', 'src', 'a.ts');
assert.equal(worktreeTaskId(project.repo, externalWt), 't7');
assert.equal(worktreeTaskId(project.repo, path.join(project.repo, 'src')), null);
const legacy = makeExternalProject({ register: false });
fs.mkdirSync(path.join(legacy.repo, '.ai'));
const legacyLoc = resolveState(legacy.repo);
assert.equal(legacyLoc.mode, 'legacy');
const legacyWt = path.join(legacyLoc.worktreesDir, 'task-t8', 'src');
assert.equal(worktreeTaskId(legacy.repo, legacyWt), 't8');
assert.equal(worktreeTaskFromPath(path.join(legacyWt, 'a.ts')), 't8');

// A different spelling of the state folder is still the state folder (case-insensitive disks).
if (process.platform === 'win32') {
  const respelled = plan.toUpperCase();
  assert.notEqual(respelled, plan);
  assert.equal(check(respelled, 'worker', 'block').decision, 'deny', 'other spelling denied');
}

legacy.cleanup();
project.cleanup();
console.log('state guard: ok');
