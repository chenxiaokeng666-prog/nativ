// Cursor hooks: payload detection and normalisation, hook check answers and exit codes, activity events
// under both install paths, and the .cursor/hooks.json writer.
import './helpers/test-home.mjs';
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { spawnSync } from 'node:child_process';
import { isCursorPayload, normalizeHookInput, formatHookAnswer, hookExitCode } from '../dist/core/hooks/dialect.js';
import { runHookCheck, pickDialect } from '../dist/commands/hook.js';
import { fromDialectPayload } from '../dist/core/activity/normalize.js';
import { claimOnStart } from '../dist/commands/hook-event.js';
import { readTaskClaims } from '../dist/modules/state/index.js';
import { applySetup } from '../dist/core/setup-assets.js';
import { mergeCursorHooks, cursorHookGroups, onlyNativCursor } from '../dist/core/setup/cursor-hooks.js';
import { buildDesiredConfig } from '../dist/core/setup/config-merger.js';
import { listGeneratedPaths } from '../dist/core/setup/gitignore-block.js';

console.log('--- Cursor hooks ---');

const dirs = [];
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cursor-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify({
    version: '1.0.0', projectName: 'c', lastUpdated: '', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [{
      id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
      targetFiles: ['src/a.ts'], status: 'in_progress', verificationCommand: 'node -e 0',
    }] }],
  }));
  return dir;
}

const pre = (dir, tool_name, tool_input, extra = {}) => ({
  hook_event_name: 'preToolUse', conversation_id: 'conv-1', generation_id: 'g1', cursor_version: '3.1',
  workspace_roots: [dir], cwd: dir, tool_name, tool_input, ...extra,
});

async function check(payload, options = {}) {
  let out = '';
  const saved = process.exitCode;
  process.exitCode = 0;
  const err = process.stderr.write;
  process.stderr.write = () => true;
  try {
    await runHookCheck(undefined, {
      input: Readable.from([JSON.stringify(payload)]), output: (t) => { out += t; }, mode: 'block', ...options,
    });
  } finally {
    process.stderr.write = err;
  }
  const code = process.exitCode;
  process.exitCode = saved;
  return { json: out ? JSON.parse(out) : null, code };
}

try {
  // Detection and normalisation
  {
    assert.equal(isCursorPayload({ hook_event_name: 'preToolUse' }), true);
    assert.equal(isCursorPayload({ hook_event_name: 'PreToolUse', conversation_id: 'c' }), true);
    assert.equal(isCursorPayload({ hook_event_name: 'PreToolUse', session_id: 's' }), false);
    assert.equal(isCursorPayload({ hook_event_name: 'stop' }), true, 'lower-case stop is Cursor\'s');
    assert.equal(isCursorPayload({ hook_event_name: 'Stop' }), false);
    assert.equal(pickDialect('claude', { hook_event_name: 'preToolUse' }), 'cursor', 'the payload beats --cli claude');
    assert.equal(pickDialect('gemini', { hook_event_name: 'BeforeTool' }), 'gemini');

    const w = normalizeHookInput('cursor', pre('/p', 'Write', { file_path: '/p/src/a.ts', contents: 'x' }));
    assert.deepEqual([w.event, w.tool, w.toolInput.file_path, w.session, w.cwd], ['pre-tool', 'write', '/p/src/a.ts', 'conv-1', '/p']);
    const s = normalizeHookInput('cursor', pre('/p', 'Write', JSON.stringify({ path: 'src/b.ts' })));
    assert.equal(s.toolInput.file_path, 'src/b.ts', 'a JSON-string tool_input and a path key');
    assert.equal(normalizeHookInput('cursor', pre('/p', 'Delete', { target_file: 'x.ts' })).tool, 'write');
    const sh = normalizeHookInput('cursor', pre('/p', 'Shell', { command: 'ls', working_directory: '/p/sub' }, { cwd: '' }));
    assert.deepEqual([sh.tool, sh.toolInput.command, sh.cwd], ['bash', 'ls', '/p/sub']);
    const rd = normalizeHookInput('cursor', { hook_event_name: 'beforeReadFile', conversation_id: 'c', file_path: '/p/.env', workspace_roots: ['/p'] });
    assert.deepEqual([rd.event, rd.rawTool, rd.toolInput.file_path, rd.cwd], ['pre-tool', 'Read', '/p/.env', '/p']);
    const mcp = normalizeHookInput('cursor', pre('/p', 'MCP:nativ_task_start', '{"taskId":"t1"}'));
    assert.equal(mcp.rawTool, 'mcp__nativ__nativ_task_start');
    assert.equal(mcp.toolInput.taskId, 't1');
    assert.equal(normalizeHookInput('cursor', pre('/p', 'MCP:other_tool', {})).rawTool, 'MCP:other_tool');
    console.log('  ✔ Cursor payloads are detected and normalised');
  }

  // Answers
  {
    assert.equal(formatHookAnswer('cursor', { kind: 'allow' }), '{"permission":"allow"}');
    assert.deepEqual(JSON.parse(formatHookAnswer('cursor', { kind: 'deny', reason: 'no' })),
      { permission: 'deny', user_message: 'no', agent_message: 'no' });
    assert.equal(JSON.parse(formatHookAnswer('cursor', { kind: 'ask', reason: 'hm' })).permission, 'deny');
    assert.equal(formatHookAnswer('cursor', { kind: 'context', text: 'warn', event: 'pre-tool' }), '{"permission":"allow"}');
    assert.deepEqual(JSON.parse(formatHookAnswer('cursor', { kind: 'context', text: 'hi', event: 'session-start' })),
      { additional_context: 'hi' });
    assert.equal(hookExitCode('cursor', { kind: 'deny', reason: 'x' }), 2);
    assert.equal(hookExitCode('cursor', { kind: 'allow' }), 0);
    assert.equal(hookExitCode('claude', { kind: 'deny', reason: 'x' }), 0);
    console.log('  ✔ answers use Cursor\'s permission format; a deny exits 2');
  }

  // Hook check end to end
  {
    const dir = project();
    let r = await check(pre(dir, 'Write', { file_path: path.join(dir, 'src', 'a.ts') }));
    assert.deepEqual([r.json, r.code], [{ permission: 'allow' }, 0]);
    r = await check(pre(dir, 'Write', { file_path: path.join(dir, 'src', 'b.ts') }));
    assert.equal(r.json.permission, 'deny');
    assert.match(r.json.agent_message, /outside the target files of task t1/);
    assert.equal(r.code, 2);
    r = await check(pre(dir, 'Write', { file_path: path.join(dir, 'src', 'b.ts') }), { cli: 'claude' });
    assert.equal(r.json.permission, 'deny', 'an imported Claude hook answers a Cursor payload in Cursor\'s format');
    r = await check({ hook_event_name: 'beforeReadFile', conversation_id: 'c', file_path: path.join(dir, '.env'), workspace_roots: [dir] });
    assert.equal(r.json.permission, 'deny', 'secret files cannot be read');
    r = await check(pre(dir, 'Write', { file_path: path.join(dir, 'src', 'b.ts') }), { mode: 'warn' });
    assert.deepEqual([r.json, r.code], [{ permission: 'allow' }, 0], 'warn mode allows');
    // Through the real CLI entry: the fast path must keep exit code 2 and read --cli after the flags
    const cli = path.resolve('bin', 'cli.js');
    const real = (payload, args) => spawnSync(process.execPath, [cli, 'hook', 'check', ...args], {
      input: JSON.stringify(payload), encoding: 'utf8', cwd: dir,
    });
    const denied = real(pre(dir, 'Write', { file_path: path.join(dir, 'src', 'b.ts') }), ['--cli', 'cursor']);
    assert.equal(denied.status, 2, denied.stderr);
    assert.equal(JSON.parse(denied.stdout).permission, 'deny');
    assert.match(denied.stderr, /outside the target files/);
    const allowed = real(pre(dir, 'Write', { file_path: path.join(dir, 'src', 'a.ts') }), ['--cli=cursor']);
    assert.deepEqual([allowed.status, JSON.parse(allowed.stdout)], [0, { permission: 'allow' }]);
    console.log('  ✔ hook check allows in scope, denies out of scope and secrets, exit 2 on deny (real CLI too)');
  }

  // Activity events and claims
  {
    const dir = project();
    const post = {
      hook_event_name: 'postToolUse', conversation_id: 'conv-9', cwd: dir, workspace_roots: [dir],
      tool_name: 'Shell', tool_input: { command: 'nativ task start t1' },
      tool_output: JSON.stringify({ exitCode: 0, stdout: '✔ Task [t1] marked as ▶ in_progress' }),
    };
    const ev = fromDialectPayload('cursor', post, {});
    assert.equal(ev.kind, 'tool');
    assert.equal(ev.lane.session, 'conv-9');
    assert.deepEqual(ev.task, { id: 't1', via: 'command' });
    assert.equal(claimOnStart(dir, ev, 'cursor', post), true);
    assert.deepEqual([readTaskClaims(dir).t1.session, readTaskClaims(dir).t1.cli], ['conv-9', 'cursor']);
    console.log('  ✔ post-tool payloads become events and claim the started task');
  }

  // Setup: .cursor/hooks.json
  {
    const desired = buildDesiredConfig({ command: '/abs/node', prefixArgs: ['/abs/cli.js'], portable: false });
    const groups = cursorHookGroups(desired);
    assert.match(groups.preToolUse[0].command, /^\/abs\/node \/abs\/cli\.js hook check --cli cursor$/);
    assert.deepEqual(Object.keys(groups).sort(),
      ['beforeReadFile', 'postToolUse', 'preToolUse', 'sessionStart', 'subagentStart', 'subagentStop']);

    const mine = { command: './lint.sh', matcher: 'Write' };
    const { merged, changes } = mergeCursorHooks({ hooks: { preToolUse: [mine] }, other: 1 }, desired);
    assert.equal(merged.version, 1);
    assert.equal(merged.other, 1);
    assert.deepEqual(merged.hooks.preToolUse[0], mine, 'user entries stay first and untouched');
    assert.equal(merged.hooks.preToolUse.length, 2);
    assert.ok(changes.length > 0);
    assert.deepEqual(mergeCursorHooks(merged, desired).changes, [], 'a second merge changes nothing');
    assert.equal(onlyNativCursor(merged, desired), false);
    assert.equal(onlyNativCursor(mergeCursorHooks({}, desired).merged, desired), true);

    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cursor-setup-'));
    dirs.push(root);
    const base = { command: 'nativ', hasBinary: (n) => n === 'nativ' };
    applySetup(root, base);
    const file = path.join(root, '.cursor', 'hooks.json');
    assert.equal(fs.existsSync(file), false, 'not written without --cli cursor or a cursor binary');
    applySetup(root, { ...base, clis: ['cursor'] });
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    const commands = Object.values(json.hooks).flat().map((h) => h.command);
    for (const kind of ['check', 'context', 'event', 'inbox']) {
      assert.ok(commands.some((c) => c.endsWith(`hook ${kind} --cli cursor`)), kind);
    }
    const again = applySetup(root, { ...base, clis: ['cursor'] });
    assert.equal(again.changes.find((c) => c.path === '.cursor/hooks.json').action, 'unchanged');
    assert.ok(listGeneratedPaths(root).includes('/.cursor/hooks.json'), 'a nativ-only file is git-ignored');
    console.log('  ✔ setup writes .cursor/hooks.json, keeps user hooks, and is idempotent');
  }
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
console.log('--- Cursor hooks tests passed ---');
