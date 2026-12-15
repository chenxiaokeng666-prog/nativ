import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listGeneratedPaths } from '../dist/core/setup/gitignore-block.js';
import { buildDesiredConfig, mergeClaudeSettings, nativHookGroups } from '../dist/core/setup/config-merger.js';
import { resolveCliInvocation } from '../dist/core/setup/types.js';
import { buildRunnerPermissions } from '../dist/runner/cli-config.js';
import { evaluateHookPayload } from '../dist/core/enforcement.js';

console.log('--- Starting Activity Hooks Setup Tests ---');

const desired = buildDesiredConfig(resolveCliInvocation({ command: 'nativ' }));
const EVENTS = ['PreToolUse', 'SessionStart', 'PostToolUse', 'SubagentStart', 'SubagentStop', 'UserPromptSubmit', 'Stop'];

const groups = nativHookGroups(desired);
assert.deepEqual(Object.keys(groups).sort(), [...EVENTS].sort());
assert.equal(groups.PostToolUse[0].matcher, 'Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell|Agent|Task|WebSearch|WebFetch|mcp__nativ__.*|mcp__plugin_nativ_nativ__.*');
assert.equal(groups.SubagentStart[0].matcher, '*');
assert.equal(groups.SubagentStop[0].matcher, '*');
assert.match(groups.PreToolUse[0].matcher, /Agent\|Task/);
// The stop check runs in step with Stop and SubagentStop, so it can send an agent back.
assert.equal(groups.Stop[0].command, 'nativ hook stop --cli claude');
assert.equal(groups.Stop[0].async, undefined);
assert.equal(groups.SubagentStop[1].command, 'nativ hook stop --cli claude');
assert.equal(groups.SubagentStop[1].async, undefined);

// Fresh project: all five events, activity ones async with timeout 10.
const fresh = mergeClaudeSettings({}, desired).merged;
assert.deepEqual(Object.keys(fresh.hooks).sort(), [...EVENTS].sort());
for (const event of ['PostToolUse', 'SubagentStart', 'SubagentStop']) {
  const hook = fresh.hooks[event][0].hooks[0];
  assert.equal(hook.command, 'nativ hook event --cli claude');
  assert.equal(hook.async, true);
  assert.equal(hook.timeout, 10);
}
assert.equal(fresh.hooks.PostToolUse[1].hooks[0].command, 'nativ hook inbox --cli claude');
assert.equal(fresh.hooks.UserPromptSubmit[0].hooks[0].command, 'nativ hook inbox --cli claude');
for (const event of ['PreToolUse', 'SessionStart']) {
  assert.equal(fresh.hooks[event][0].hooks[0].async, undefined);
}

// Re-run changes nothing.
const again = mergeClaudeSettings(JSON.parse(JSON.stringify(fresh)), desired);
assert.deepEqual(again.changes.filter((c) => c.startsWith('hooks.')), []);
assert.deepEqual(again.merged, fresh);

// Older settings with two events (old matcher) gain the three groups; user groups survive.
const userGroup = { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo mine' }] };
const older = {
  hooks: {
    PreToolUse: [
      userGroup,
      {
        matcher: 'Write|Edit|MultiEdit|NotebookEdit',
        hooks: [{ type: 'command', command: 'nativ hook check --cli claude', timeout: 10 }],
      },
    ],
    SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'nativ hook context --cli claude', timeout: 10 }] }],
    PostToolUse: [userGroup],
  },
};
const upgraded = mergeClaudeSettings(older, desired);
assert.deepEqual(upgraded.merged.hooks.PreToolUse[0], userGroup);
assert.match(upgraded.merged.hooks.PreToolUse[1].matcher, /Agent\|Task/);
assert.deepEqual(upgraded.merged.hooks.PostToolUse[0], userGroup);
assert.equal(upgraded.merged.hooks.PostToolUse.length, 3);
assert.equal(upgraded.merged.hooks.SubagentStart.length, 1);
assert.equal(upgraded.merged.hooks.SubagentStop.length, 2, 'activity and the stop check');
assert.equal(upgraded.merged.hooks.Stop.length, 1, 'an older project gains the stop check');

// The runner's settings keep only PreToolUse.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-activity-hooks-'));
const perms = buildRunnerPermissions({ verificationCommand: 'npm test' }, root);
assert.deepEqual(Object.keys(perms.hooks ?? {}), ['PreToolUse']);

// The wider PreToolUse matcher cannot change a decision: spawn tools are not write tools.
for (const tool_name of ['Agent', 'Task']) {
  const check = evaluateHookPayload({ tool_name, tool_input: { prompt: 'x' }, cwd: root });
  assert.equal(check.output, null);
}

// Files written by older releases (each shipped PreToolUse matcher) are still recognised.
const W = 'Write|Edit|MultiEdit|NotebookEdit';
const oldPre = [W, `${W}|Agent|Task`, `${W}|Bash|Agent|Task`, groups.PreToolUse[0].matcher];
for (const matcher of oldPre) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-oldmatcher-'));
  fs.mkdirSync(path.join(dir, '.claude'));
  const hooks = { PreToolUse: [{ matcher, hooks: [{ type: 'command', command: groups.PreToolUse[0].command, timeout: groups.PreToolUse[0].timeout }] }] };
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ hooks }));
  assert.ok(listGeneratedPaths(dir).includes('/.claude/settings.json'), `recognises matcher ${matcher}`);
  fs.rmSync(dir, { recursive: true, force: true });
}

fs.rmSync(root, { recursive: true, force: true });
console.log('--- Activity Hooks Setup Tests Passed ---');
