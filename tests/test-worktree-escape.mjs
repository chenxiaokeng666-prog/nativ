import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { checkWrite } = await import(pathToFileURL(path.join(repoRoot, 'dist', 'core', 'enforcement.js')).href);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-escape-'));

function task(id, status, targetFiles) {
  return { id, status, targetFiles };
}

try {
  fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
  const tasks = [
    task('t1', 'in_progress', ['src/a.ts']),
    task('t2', 'in_progress', ['src/a.ts']),
    task('t3', 'in_progress', ['src/c.ts']),
    task('t4', 'pending', ['src/d.ts']),
  ];
  fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [{ tasks }] }));
  for (const id of ['t1', 't2', 't4']) fs.mkdirSync(path.join(root, '.worktrees', `task-${id}`, 'src'), { recursive: true });

  const wt1 = path.join(root, '.worktrees', 'task-t1');
  const run = (filePath, mode = 'warn', cwd = wt1) => checkWrite({ filePath, toolName: 'Write', cwd, mode });

  const deny = run(path.join(root, 'src', 'a.ts'));
  assert.equal(deny.decision, 'deny');
  assert.equal(deny.rule, 'worktree_escape');
  assert.ok(deny.reason.includes('task-t1'), 'message names the worktree path');
  for (const mode of ['off', 'warn', 'block']) assert.equal(run(path.join(root, 'src', 'a.ts'), mode).decision, 'deny');

  const back = [root, 'src', 'a.ts'].join('\\').replace(/\//g, '\\');
  if (path.sep === '\\') assert.equal(run(back).rule, 'worktree_escape', 'backslash path');

  assert.deepEqual(run(path.join(root, 'src', 'a.ts')).taskIds, ['t1', 't2'], 'two tasks, one file');

  const inside = run(path.join(root, '.worktrees', 'task-t1', 'src', 'a.ts'), 'warn', path.join(root, '.worktrees', 'task-t1'));
  assert.notEqual(inside.rule, 'worktree_escape', 'worktree write allowed');
  assert.notEqual(run(path.join(root, '.worktrees', 'task-t1', 'src', 'a.ts')).rule, 'worktree_escape');

  assert.notEqual(run(path.join(root, 'src', 'other.ts')).rule, 'worktree_escape', 'untargeted file');
  assert.notEqual(run(path.join(root, 'src', 'c.ts')).rule, 'worktree_escape', 'no worktree for t3');
  assert.equal(run(path.join(root, 'src', 'd.ts')).rule, 'worktree_escape', 'pending task with a worktree');

  assert.notEqual(run(path.join(root, 'src', 'a.ts'), 'warn', root).rule, 'worktree_escape', 'main session alone');
  const chat = (role, file = 'src/a.ts') => checkWrite({ filePath: path.join(root, file), toolName: 'Write', cwd: root, role });
  assert.equal(chat('worker').rule, 'worktree_escape', 'chat-mode worker at the main root');
  assert.equal(chat('nativ:worker').decision, 'deny');
  assert.notEqual(chat('architect').rule, 'worktree_escape', 'architect exempt');
  assert.notEqual(chat(undefined).rule, 'worktree_escape', 'main session exempt');
  assert.notEqual(chat('worker', 'src/other.ts').rule, 'worktree_escape');
  fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [{ tasks: [
    task('t1', 'in_progress', ['CHANGELOG.md']), task('t3', 'in_progress', ['src/c.ts']),
  ] }] }));
  const hook = await import(pathToFileURL(path.join(repoRoot, 'dist', 'core', 'enforcement.js')).href);
  const out = hook.evaluateHookPayload({
    tool_name: 'Edit', agent_type: 'worker', cwd: root, tool_input: { file_path: path.join(root, 'CHANGELOG.md') },
  });
  assert.equal(out.result.rule, 'worktree_escape', 'task-201 incident');
  assert.equal(out.output.hookSpecificOutput.permissionDecision, 'deny');

  process.env.NATIV_TASK_ID = 't3';
  process.env.NATIV_WORKTREE = path.join(root, '.worktrees', 'task-t3');
  assert.equal(run(path.join(root, 'src', 'c.ts')).rule, 'worktree_escape', 'env marks a worktree task');
  console.log('worktree escape: ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
