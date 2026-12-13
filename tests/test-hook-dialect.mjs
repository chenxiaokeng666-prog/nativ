import assert from 'node:assert/strict';
import { normalizeHookInput, formatHookAnswer, detectDialect } from '../dist/core/hooks/dialect.js';

const base = { cwd: '/p', session_id: 's1' };
const claude = normalizeHookInput('claude', {
  ...base, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'a.ts' },
});
assert.equal(claude.event, 'pre-tool');
assert.equal(claude.tool, 'write');
assert.equal(claude.toolInput.file_path, 'a.ts');
assert.equal(claude.session, 's1');

const gemini = normalizeHookInput('gemini', {
  ...base, hook_event_name: 'BeforeTool', tool_name: 'write_file', tool_input: { file_path: 'a.ts' },
});
assert.equal(gemini.event, 'pre-tool');
assert.equal(gemini.tool, 'write');
assert.equal(gemini.toolInput.file_path, 'a.ts');

const patch = '*** Begin Patch\n*** Add File: x/new.ts\n+hi\n*** Update File: y.ts\n*** Delete File: z.ts\n*** End Patch';
const codex = normalizeHookInput('codex', {
  ...base, hook_event_name: 'PreToolUse', tool_name: 'apply_patch', tool_input: { command: patch },
});
assert.equal(codex.tool, 'edit');
assert.deepEqual(codex.toolInput.paths, ['x/new.ts', 'y.ts', 'z.ts']);
assert.equal(codex.toolInput.file_path, 'x/new.ts');
const exec = { ...base, hook_event_name: 'PreToolUse', tool_name: 'exec_command' };
assert.equal(normalizeHookInput('codex', exec).tool, 'bash');
assert.equal(normalizeHookInput('gemini', { hook_event_name: 'BeforeAgent' }).event, 'pre-step');

for (const bad of [null, 'x', 42, [], {}, { hook_event_name: 'Nope' }]) {
  assert.equal(normalizeHookInput('claude', bad), null);
}
assert.equal(normalizeHookInput('unknown', { hook_event_name: 'PreToolUse' }), null);

assert.equal(detectDialect({ hook_event_name: 'BeforeTool' }), 'gemini');
assert.equal(detectDialect({ hook_event_name: 'PreToolUse' }), 'claude');
assert.equal(detectDialect(null), 'claude');

const deny = { kind: 'deny', reason: 'no' };
for (const d of ['claude', 'codex']) {
  const out = JSON.parse(formatHookAnswer(d, deny));
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(out.hookSpecificOutput.permissionDecisionReason, 'no');
}
assert.deepEqual(JSON.parse(formatHookAnswer('gemini', deny)), { decision: 'deny', reason: 'no' });

const ctx = (event) => ({ kind: 'context', text: 'hi', event });
const name = (d, e) => JSON.parse(formatHookAnswer(d, ctx(e))).hookSpecificOutput.hookEventName;
assert.equal(name('claude', 'post-tool'), 'PostToolUse');
assert.equal(name('gemini', 'post-tool'), 'AfterTool');
assert.equal(name('gemini', 'pre-step'), 'BeforeAgent');
assert.equal(JSON.parse(formatHookAnswer('codex', ctx('pre-step'))).hookSpecificOutput.additionalContext, 'hi');
assert.equal(formatHookAnswer('codex', ctx('stop')), null);
assert.equal(formatHookAnswer('gemini', ctx('pre-tool')), null);
assert.equal(formatHookAnswer('claude', { kind: 'allow' }), null);
console.log('hook dialect tests passed');
