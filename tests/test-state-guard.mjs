// State folder guard: absolute-path protection, the ask answer, and its per-CLI format.
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';
import { resolveState, statePath } from '../src/modules/state/index.ts';
import { checkWrite } from '../dist/core/enforcement.js';
import { evaluateHookPayload } from '../dist/core/enforcement.js';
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

project.cleanup();
console.log('state guard: ok');
