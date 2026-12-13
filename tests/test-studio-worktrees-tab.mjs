import assert from 'node:assert/strict';
import { states } from './fixtures/studio-surfaces/tasks-worktrees.mjs';

// Run with `npx tsx tests/test-studio-worktrees-tab.mjs`.
console.log('--- Starting Studio Worktrees tab verification ---');

const byName = Object.fromEntries(states.map((s) => [s.name, s.html]));
assert.deepEqual(Object.keys(byName), ['ready', 'loading', 'empty', 'error'], 'four states');

const ready = byName.ready;
assert.equal((ready.match(/class="wt-card"/g) || []).length, 4, 'one card per worktree');
assert.ok(ready.includes('<code>dev</code>'), 'base branch named in the intro');
assert.ok(ready.includes('4 tasks are running side by side'), 'intro counts the cards');
assert.ok(ready.includes('agent/loose-copy'), 'a copy with no task still gets a card');
assert.ok(ready.includes('data-act="wt-diff" data-key="agent/loose-copy">Details'),
  'Details opens the Changes view by branch');
assert.ok(!/data-act="wt-remove"/.test(ready), 'no Remove on a card');
for (const text of ['agent/t-1', 'worker · claude sonnet-5-5', 'worker · openai gpt-5',
  '2 files changed', '3 commits ahead of dev', '1 commit ahead of dev', 'verified']) {
  assert.ok(ready.includes(text), `card shows ${text}`);
}
for (const state of ['● Working', '● Checking', '● Ready to merge']) {
  assert.ok(ready.includes(state), `state ${state}`);
}
assert.ok(ready.includes('data-act="tasks-wt-log" data-tid="t-1"'), 'Transcript on a live copy');
assert.ok(ready.includes('data-act="tasks-wt-open" data-tid="t-3"'), 'Details on a ready copy');
assert.ok(!/>Merge<|>Remove<|data-act="wt-(merge|remove)/.test(ready), 'no merge or remove on a card');
assert.ok(!/lane|session|run-/i.test(ready.replace(/side by side/g, '')), 'no lane or session id');
assert.ok(!ready.includes('<table'), 'cards, not a table');

assert.ok(byName.loading.includes('skel'), 'loading skeleton');
assert.ok(byName.empty.includes('No task is running in its own copy of the code right now.'), 'empty');
assert.ok(byName.error.includes('Server unreachable') && byName.error.includes('data-act="tasks-wt-retry"'),
  'error with Retry');
console.log('✔ Worktrees tab checks passed');
