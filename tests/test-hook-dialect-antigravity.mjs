import assert from 'node:assert/strict';
import { normalizeHookInput, formatHookAnswer, detectDialect } from '../dist/core/hooks/dialect.js';

const base = { cwd: '/p', conversationId: 'c1', hookEventName: 'PreToolUse' };
const call = (name, args) => ({ ...base, toolCall: { name, args } });
const shell = normalizeHookInput('antigravity', call('run_command', { CommandLine: 'ls' }));
assert.equal(shell.tool, 'bash');
assert.equal(shell.toolInput.command, 'ls');
assert.equal(shell.session, 'c1');
assert.equal(shell.event, 'pre-tool');
const write = normalizeHookInput('antigravity', call('write_to_file', { Path: 'a.ts' }));
assert.equal(write.tool, 'write');
assert.equal(write.toolInput.file_path, 'a.ts');
assert.equal(normalizeHookInput('antigravity', call('write_file', { Path: 'b' })).tool, 'write');
const edit = normalizeHookInput('antigravity', call('replace_file_content', { TargetFile: 'c.ts' }));
assert.equal(edit.tool, 'edit');
assert.equal(edit.toolInput.file_path, 'c.ts');
const noPath = normalizeHookInput('antigravity', call('multi_replace_file_content', {}));
assert.equal(noPath.tool, 'edit');
assert.equal(noPath.toolInput.file_path, undefined);
assert.equal(normalizeHookInput('antigravity', call('search_web', {})).tool, 'web-search');
assert.equal(normalizeHookInput('antigravity', call('read_url_content', {})).tool, 'web-fetch');
assert.equal(normalizeHookInput('antigravity', { hookEventName: 'Nope' }), null);
assert.equal(detectDialect(base), 'antigravity');

assert.deepEqual(
  JSON.parse(formatHookAnswer('antigravity', { kind: 'deny', reason: 'no' })),
  { decision: 'deny', reason: 'no' },
);
assert.deepEqual(
  JSON.parse(formatHookAnswer('antigravity', { kind: 'allow' })),
  { decision: 'auto_approve' },
);
const ctx = { kind: 'context', text: 'hi', event: 'session-start' };
assert.deepEqual(
  JSON.parse(formatHookAnswer('antigravity', ctx)),
  { injectSteps: [{ systemMessage: { systemMessage: 'hi' } }] },
);
const pre = normalizeHookInput('antigravity', { ...base, hookEventName: 'PreInvocation' });
assert.equal(pre.event, 'pre-step');
assert.equal(normalizeHookInput('antigravity', { ...base, hookEventName: 'PostInvocation' }), null);
const preAnswer = formatHookAnswer('antigravity', { ...ctx, event: 'pre-step' });
assert.deepEqual(JSON.parse(preAnswer), { injectSteps: [{ systemMessage: { systemMessage: 'hi' } }] });
for (const event of ['pre-tool', 'post-tool']) {
  assert.equal(formatHookAnswer('antigravity', { ...ctx, event }), null);
}
console.log('ok');
