// Worktree create, scope guard and merge when state lives outside the project tree.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
// A completed task's stored command runs this under plain node, so it registers tsx itself.
const { register } = await import('tsx/esm/api');
register();

const { makeExternalProject, git } = await import('./helpers/external-project.mjs');
const { worktreeCreate, worktreeRemove } = await import('../src/runner/worktree-actions.ts');
const { mergeAgentWorktree } = await import('../src/core/worktree-merge.ts');
const { resolveMainRoot, resolveProjectRoot } = await import('../src/core/root-resolver.ts');
const { worktreeTaskFromPath } = await import('../src/core/enforcement.ts');
const { checkWrite } = await import('../src/core/enforcement.ts');
const { workerBrief } = await import('../src/runner/worker-brief.ts');
const { statePath } = await import('../src/modules/state/index.ts');
const { resolveState } = await import('../src/modules/state/index.ts');

const proj = makeExternalProject();
process.env.NATIV_HOME = proj.home;
const same = (a, b) => assert.equal(fs.realpathSync(a), fs.realpathSync(b));
const inTree = () => ['.worktrees', '.ai'].filter((n) => fs.existsSync(path.join(proj.repo, n)));

try {
  const loc = resolveState(proj.repo);
  assert.equal(loc.mode, 'external');

  // Worktree create needs the ids in the plan; t1 owns a.js so the guard has a task to protect.
  const plan = {
    milestones: [{ tasks: [
      { id: 't1', status: 'in_progress', targetFiles: ['a.js'] },
      { id: 't2', status: 'pending', targetFiles: ['b.js'] },
    ] }],
  };
  fs.mkdirSync(path.dirname(statePath(loc, 'plan')), { recursive: true });
  fs.writeFileSync(statePath(loc, 'plan'), JSON.stringify(plan));

  const created = await worktreeCreate('t1', proj.repo, { json: true });
  assert.ok(created.result?.success, 'worktree create succeeds');
  const wt = created.result.worktreeDir;
  assert.ok(fs.existsSync(path.join(wt, '.git')), 'worktree exists');
  const expected = path.join(proj.home, 'worktrees', proj.id, 'task-t1');
  same(wt, expected);
  assert.deepEqual(inTree(), [], 'no .worktrees or .ai in the project');
  assert.ok(!fs.existsSync(path.join(wt, '.ai')), 'no .ai mount in external mode');

  // Main checkout and state resolve from inside the worktree.
  same(resolveMainRoot(wt), proj.repo);
  same(resolveProjectRoot(wt), proj.repo);
  const inner = resolveState(wt);
  assert.equal(inner.mode, 'external');
  assert.equal(inner.stateDir, loc.stateDir);

  // Scope guard: the path is recognised as that task's worktree.
  assert.equal(worktreeTaskFromPath(path.join(wt, 'src', 'a.js'), proj.repo), 't1');
  assert.equal(worktreeTaskFromPath(path.join(proj.repo, 'a.js'), proj.repo), null);

  const escape = checkWrite({ cwd: wt, filePath: path.join(proj.repo, 'a.js'), mode: 'block' });
  assert.equal(escape.decision, 'deny', 'write into the main checkout is blocked');
  assert.equal(escape.rule, 'worktree_escape');
  const brief = await workerBrief(proj.repo, 't1');
  assert.ok(path.isAbsolute(brief.worktree), 'brief gives an absolute worktree path');
  same(brief.worktree, wt);

  const { renderStart } = await import('../src/app/task-text.ts');
  const started = renderStart({ ok: true, taskId: 't1' }, 't1', proj.repo);
  const startText = started.lines.map((l) => l.text).join('\n');
  assert.ok(startText.includes(path.normalize(brief.worktree)), 'task start prints the absolute worktree path');

  // Merge brings the agent work back and cleans up.
  fs.writeFileSync(path.join(wt, 'agent.txt'), 'work');
  const out = mergeAgentWorktree(proj.repo, 't1');
  assert.ok(out.merged && out.cleanedUp, out.message);
  assert.ok(fs.existsSync(path.join(proj.repo, 'agent.txt')), 'agent file merged');
  assert.ok(!fs.existsSync(wt), 'worktree folder removed');
  assert.deepEqual(inTree(), [], 'no .worktrees or .ai after merge');

  // Remove without merging also leaves nothing in the project.
  const second = await worktreeCreate('t2', proj.repo, { json: true });
  assert.ok(second.result?.success);
  await worktreeRemove('t2', proj.repo, { json: true, force: true });
  assert.ok(!fs.existsSync(second.result.worktreeDir), 'second worktree removed');
  assert.deepEqual(inTree(), [], 'no .worktrees or .ai after remove');
  assert.equal(git(proj.repo, 'status', '--porcelain').includes('.worktrees'), false);
  console.log('worktree external: ok');
} finally {
  proj.cleanup();
}
