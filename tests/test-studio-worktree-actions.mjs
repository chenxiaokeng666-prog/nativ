import vm from 'node:vm';
import assert from 'node:assert/strict';

// Run with `npx tsx tests/test-studio-worktree-actions.mjs`: worktree actions in the task drawer.
import { worktreeActionsScript } from '../src/server/studio-ui/shell/worktree-actions.ts';
import { detailScript } from '../src/server/studio-ui/shell/detail.ts';

assert.ok(detailScript.includes(worktreeActionsScript), 'detail script carries the module');
assert.ok(!worktreeActionsScript.includes('`') && !worktreeActionsScript.includes('${'), 'no template syntax');

function load(human, worktrees) {
  const calls = { confirm: [], diff: [], post: [], toast: [] };
  const ctx = {
    Studio: { hasKey: () => human },
    pipe: { worktrees, busy: {}, session: { human } },
    esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
    taskById: () => ({ status: 'completed' }),
    refreshDetail() {},
    confirmDialog: (o, ok) => calls.confirm.push([o, ok]),
    openConsole: (...a) => calls.diff.push(a),
    postJson: (u, b) => { calls.post.push([u, b]); return new Promise(() => {}); },
    toast: (m) => calls.toast.push(m),
    fetchPipeline() {},
  };
  vm.runInNewContext(worktreeActionsScript, ctx);
  return { S: ctx.Studio, ctx, calls };
}

const wt = { isAgentWorktree: true, taskId: 'task-9', branch: 'agent/task-task-9', changedFiles: 4, aheadOfDev: 2 };
const keyed = load(true, [wt]);
const html = keyed.S.worktreeActions({ id: 'task-9' });
for (const s of ['Copy of the code', 'agent/task-task-9', '>4<', '>2<', 'View changes', 'Merge', 'Remove']) {
  assert.ok(html.includes(s), 'block has ' + s);
}
assert.equal(keyed.S.worktreeActions('agent/task-task-9'), html, 'branch gives the same block');
assert.equal(keyed.S.worktreeActions({ id: 'task-none' }), '', 'no worktree, no block');

const noKey = load(false, [wt]).S.worktreeActions('task-9');
assert.ok(noKey.includes('View changes'), 'diff stays without key');
assert.ok(!noKey.includes('wt-merge') && !noKey.includes('wt-remove'), 'merge and remove hidden');

keyed.S.worktreeAct('wt-diff', 'task-9');
assert.equal(keyed.calls.diff[0].join(), 'task-9,false,diff');
keyed.S.worktreeAct('wt-merge', 'task-9');
assert.equal(keyed.calls.confirm[0][0].title, 'Merge to Main');
assert.equal(keyed.calls.post.length, 0, 'merge waits for confirm');
keyed.calls.confirm[0][1]();
assert.equal(JSON.stringify(keyed.calls.post[0]),
  JSON.stringify(['/api/pipeline/worktrees/action', { action: 'merge', taskId: 'task-9' }]));
assert.ok(keyed.S.worktreeActions('task-9').includes('Merging...'), 'pending text');
keyed.S.worktreeAct('wt-remove', 'task-9');
assert.equal(keyed.calls.confirm[1][0].danger, true, 'remove is a danger confirm');

const blocked = load(true, [{ ...wt, mergeEligible: false, mergeBlockedReason: 'Tests fail' }]);
assert.match(blocked.S.worktreeActions('task-9'), /wt-merge[^>]*disabled title="Tests fail"/, 'refusal text');

console.log('worktree actions ok');
