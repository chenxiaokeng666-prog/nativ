// OpenCode hooks: payload normalisation, hook check exit codes, and the generated plugin run for real
// (loaded like OpenCode loads it, calling the real nativ CLI), plus setup, gitignore and doctor.
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { detectDialect, normalizeHookInput, formatHookAnswer, hookExitCode } from '../dist/core/hooks/dialect.js';
import { runHookCheck } from '../dist/commands/hook.js';
import { fromDialectPayload } from '../dist/core/activity/normalize.js';
import { readTaskClaims } from '../dist/modules/state/index.js';
import { applySetup } from '../dist/core/setup-assets.js';
import { splitCommand } from '../dist/core/setup/opencode-plugin.js';
import { listGeneratedPaths } from '../dist/core/setup/gitignore-block.js';
import { checkCliHooks } from '../dist/core/harness-integrity.js';

console.log('--- OpenCode hooks ---');

const dirs = [];
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-opencode-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify({ enforcement: { mode: 'block' } }));
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify({
    version: '1.0.0', projectName: 'o', lastUpdated: '', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [{
      id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
      targetFiles: ['src/a.ts'], status: 'in_progress', verificationCommand: 'node -e 0',
    }] }],
  }));
  return dir;
}

const before = (dir, tool, args) => ({
  hook_event_name: 'tool.execute.before', tool, sessionID: 'ses_1', callID: 'call_1', args, directory: dir,
});

async function check(payload, mode = 'block') {
  let out = '';
  const saved = process.exitCode;
  process.exitCode = 0;
  const err = process.stderr.write;
  process.stderr.write = () => true;
  try {
    await runHookCheck(undefined, { input: Readable.from([JSON.stringify(payload)]), output: (t) => { out += t; }, mode });
  } finally {
    process.stderr.write = err;
  }
  const code = process.exitCode;
  process.exitCode = saved;
  return { out, code };
}

const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};

try {
  // Normalisation
  {
    assert.equal(detectDialect({ hook_event_name: 'tool.execute.before' }), 'opencode');
    const w = normalizeHookInput('opencode', before('/p', 'write', { filePath: '/p/src/a.ts', content: 'x' }));
    assert.deepEqual([w.event, w.tool, w.toolInput.file_path, w.session, w.toolUseId, w.cwd],
      ['pre-tool', 'write', '/p/src/a.ts', 'ses_1', 'call_1', '/p']);
    assert.equal(normalizeHookInput('opencode', before('/p', 'edit', { filePath: 'x.ts' })).tool, 'edit');
    const patch = normalizeHookInput('opencode', before('/p', 'apply_patch', {
      patchText: '*** Begin Patch\n*** Add File: src/new.ts\n+x\n*** Update File: src/a.ts\n*** End Patch',
    }));
    assert.deepEqual([patch.tool, patch.toolInput.paths], ['edit', ['src/new.ts', 'src/a.ts']]);
    const sh = normalizeHookInput('opencode', before('/p', 'bash', { command: 'ls', workdir: '/p/sub' }));
    assert.deepEqual([sh.tool, sh.cwd], ['bash', '/p/sub']);
    assert.equal(normalizeHookInput('opencode', before('/p', 'read', { filePath: '.env' })).tool, 'read');
    assert.equal(normalizeHookInput('opencode', before('/p', 'nativ_nativ_task_start', {})).rawTool, 'mcp__nativ__nativ_task_start');
    assert.equal(formatHookAnswer('opencode', { kind: 'deny', reason: 'x' }), null, 'the plugin reads only the exit code');
    assert.equal(hookExitCode('opencode', { kind: 'ask', reason: 'x' }), 2);
    console.log('  ✔ OpenCode payloads are normalised (write, edit, apply_patch, bash, read, MCP)');
  }

  // Hook check
  {
    const dir = project();
    assert.equal((await check(before(dir, 'write', { filePath: path.join(dir, 'src', 'a.ts') }))).code, 0);
    const out = await check(before(dir, 'write', { filePath: path.join(dir, 'src', 'b.ts') }));
    assert.deepEqual([out.code, out.out], [2, '']);
    assert.equal((await check(before(dir, 'apply_patch', {
      patchText: '*** Begin Patch\n*** Update File: src/a.ts\n*** Delete File: src/z.ts\n*** End Patch',
    }))).code, 2, 'every file in a patch is checked');
    assert.equal((await check(before(dir, 'write', { filePath: path.join(dir, 'src', 'b.ts') }), 'warn')).code, 0);
    console.log('  ✔ hook check exits 2 on a deny and 0 otherwise');
  }

  // Activity
  {
    const dir = project();
    const ev = fromDialectPayload('opencode', {
      hook_event_name: 'tool.execute.after', tool: 'bash', sessionID: 'ses_7', callID: 'c', directory: dir,
      args: { command: 'nativ task start t1' }, output: '✔ Task [t1] marked as ▶ in_progress',
    }, {});
    assert.deepEqual([ev.kind, ev.lane.session, ev.task.id], ['tool', 'ses_7', 't1']);
    console.log('  ✔ tool.execute.after becomes an activity event');
  }

  // The generated plugin, end to end
  {
    const dir = project();
    const res = applySetup(dir, { command: 'nativ', hasBinary: (n) => n === 'nativ', clis: ['opencode'] });
    const file = path.join(dir, '.opencode', 'plugins', 'nativ.js');
    assert.ok(fs.existsSync(file));
    assert.equal(res.changes.find((c) => c.path === '.opencode/plugins/nativ.js').action, 'created');
    const mod = await import(pathToFileURL(file).href);
    const hooks = await mod.NativPlugin({ directory: dir, worktree: dir });
    const call = (tool, args) => hooks['tool.execute.before']({ tool, sessionID: 'ses_9', callID: 'k' }, { args });

    await call('write', { filePath: path.join(dir, 'src', 'a.ts'), content: 'x' });
    await assert.rejects(call('write', { filePath: path.join(dir, 'src', 'b.ts'), content: 'x' }),
      /outside the target files of task t1/);
    await assert.rejects(call('read', { filePath: path.join(dir, '.env') }), /credential|secret/i);

    await hooks['tool.execute.after'](
      { tool: 'bash', sessionID: 'ses_9', callID: 'k2', args: { command: 'nativ task start t1' } },
      { output: '✔ Task [t1] marked as ▶ in_progress', title: '', metadata: {} },
    );
    assert.ok(await waitFor(() => readTaskClaims(dir).t1?.session === 'ses_9'), 'the after hook records the claim');
    assert.equal(readTaskClaims(dir).t1.cli, 'opencode');
    console.log('  ✔ the generated plugin blocks by throwing and records activity, through the real CLI');

    const again = applySetup(dir, { command: 'nativ', hasBinary: (n) => n === 'nativ', clis: ['opencode'] });
    assert.equal(again.changes.find((c) => c.path === '.opencode/plugins/nativ.js').action, 'unchanged');
    assert.ok(listGeneratedPaths(dir).includes('/.opencode/plugins/nativ.js'));
    const finding = checkCliHooks(dir, (n) => n === 'opencode' || n === 'nativ').find((f) => f.id === 'hooks:opencode');
    assert.equal(finding.status, 'ok');

    fs.writeFileSync(file, '// my own plugin\n');
    const kept = applySetup(dir, { command: 'nativ', hasBinary: (n) => n === 'nativ', clis: ['opencode'] });
    assert.equal(fs.readFileSync(file, 'utf8'), '// my own plugin\n', 'an owner\'s plugin is never overwritten');
    assert.ok(kept.changes.some((c) => c.path === '.opencode/plugins/nativ.js' && c.action === 'skipped'));
    assert.equal(checkCliHooks(dir, (n) => n === 'opencode').find((f) => f.id === 'hooks:opencode').status, 'warn');
    console.log('  ✔ setup is idempotent, git-ignored, checked by doctor, and leaves an owner\'s file alone');
  }

  assert.deepEqual(splitCommand('"/a b/node" /c/cli.js'), ['/a b/node', '/c/cli.js']);
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
console.log('--- OpenCode hooks tests passed ---');
