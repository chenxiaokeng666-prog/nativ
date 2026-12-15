// The inspector diff routes leave out nativ's own bookkeeping files. Run with `npx tsx`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diffWithoutFiles } from '../src/core/activity/git-changes.ts';
import { handleTaskChanges } from '../src/server/routes/activity-routes.ts';
import { handleWorktreeDiff } from '../src/server/routes/worktree-routes.ts';
import { runTaskStart } from '../dist/commands/task.js';

console.log('--- Inspector diff hides bookkeeping ---');

const dirs = [];
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' }).toString();
function write(dir, rel, text) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
}

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-inspector-'));
  dirs.push(dir);
  const plan = {
    version: '1.0.0', projectName: 'ins', lastUpdated: '', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [{
      id: 't1', title: 'T', description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['src/a.ts'],
      status: 'pending', verificationCommand: 'node -e 0',
    }] }],
  };
  write(dir, '.ai/master_plan.json', JSON.stringify(plan, null, 2));
  write(dir, '.ai/api_contracts.json', '{"endpoints":[]}\n');
  write(dir, 'src/a.ts', 'export const a = 1;\n');
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  return dir;
}

const savedAgent = process.env.NATIV_AGENT_ID;
process.env.NATIV_AGENT_ID = 'agent-inspector';

try {
  // The diff helper drops whole file sections and keeps what it cannot read
  {
    const diff = [
      'diff --git a/.ai/master_plan.json b/.ai/master_plan.json', '--- a/.ai/master_plan.json', '+++ b/.ai/master_plan.json',
      '@@ -1 +1 @@', '-{}', '+{"x":1}',
      'diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1 +1 @@', '-a', '+b',
      'diff --git "a/odd name" "b/odd name"', '+x', '',
    ].join('\n');
    const out = diffWithoutFiles(diff, new Set(['.ai/master_plan.json']));
    assert.ok(!out.includes('master_plan'), 'the bookkeeping section is gone');
    assert.ok(out.startsWith('diff --git a/src/a.ts b/src/a.ts'), 'the code section stays whole');
    assert.ok(out.includes('"a/odd name"'), 'an unreadable header is kept');
    assert.equal(diffWithoutFiles(diff, new Set()), diff);
    assert.equal(diffWithoutFiles('', new Set(['x'])), '');
    console.log('ok the diff helper drops file sections');
  }

  // Main-tree task: GET /api/pipeline/tasks/changes
  {
    const dir = repo();
    const logs = [console.log, console.error];
    console.log = () => {};
    console.error = () => {};
    try { await runTaskStart('t1', dir); } finally { [console.log, console.error] = logs; }
    write(dir, 'src/a.ts', 'export const a = 2;\n');
    write(dir, '.ai/api_contracts.json', '{"endpoints":[{"path":"/x"}]}\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'work, with the plan and ledger written by task start');

    const body = await handleTaskChanges(dir, new URLSearchParams('taskId=t1&full=1'));
    const paths = body.files.map((f) => f.path).sort();
    assert.deepEqual(paths, ['.ai/api_contracts.json', 'src/a.ts'], 'code and contracts stay; plan and ledger go');
    assert.ok(body.bookkeepingHidden >= 1, 'it says how many were hidden');
    assert.ok(body.diff.includes('diff --git a/src/a.ts b/src/a.ts'));
    assert.ok(body.diff.includes('api_contracts.json'), 'a contract change is part of the work');
    assert.ok(!body.diff.includes('master_plan.json') && !body.diff.includes('governor_ledger'), 'no bookkeeping in the diff');
    console.log('ok the main-tree diff hides bookkeeping and keeps contracts');
  }

  // Agent worktree: GET /api/pipeline/worktrees/diff
  {
    const dir = repo();
    const wt = path.join(dir, '.worktrees', 'task-t1');
    git(dir, 'worktree', 'add', '-q', '-b', 'agent/task-t1', wt);
    write(wt, 'src/a.ts', 'export const a = 3;\n');
    write(wt, 'src/new.ts', 'export const n = 1;\n');
    write(wt, '.ai/master_plan.json', '{"changed":true}\n');
    write(wt, '.nativ/events/events-x.jsonl', '{"v":1}\n');

    const body = await handleWorktreeDiff(dir, new URLSearchParams('taskId=t1'));
    assert.deepEqual([...body.filesChanged].sort(), ['src/a.ts', 'src/new.ts']);
    assert.equal(body.bookkeepingHidden, 2);
    assert.equal(body.hasChanges, true);
    assert.ok(body.diff.includes('src/a.ts') && body.diff.includes('src/new.ts'));
    assert.ok(!body.diff.includes('master_plan.json') && !body.diff.includes('events-x.jsonl'));

    // Restore it the way git checks it out: on Windows, LF written over a CRLF checkout still reads as modified.
    git(wt, 'checkout', '--', 'src/a.ts');
    fs.rmSync(path.join(wt, 'src/new.ts'));
    const only = await handleWorktreeDiff(dir, new URLSearchParams('taskId=t1'));
    assert.deepEqual(only.filesChanged, []);
    assert.equal(only.hasChanges, false, 'bookkeeping alone is no work');
    assert.equal(only.diff, '');
    console.log('ok the worktree diff hides bookkeeping, tracked and untracked');
  }

  console.log('Inspector diff bookkeeping tests passed.');
} finally {
  if (savedAgent === undefined) delete process.env.NATIV_AGENT_ID;
  else process.env.NATIV_AGENT_ID = savedAgent;
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
