import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
delete process.env.NATIV_ROLE;
const { runLearnPropose, runLearnList } = await import('../src/commands/learn.ts');
const { runFindingList } = await import('../src/commands/finding.ts');
const { runPlanList } = await import('../src/commands/plan.ts');
const { resolveState, statePath } = await import('../src/modules/state/index.ts');

const sub = path.join(p.repo, 'sub');
fs.mkdirSync(sub);
const wt = path.join(p.home, 'worktrees', p.id, 'task-1');
fs.mkdirSync(path.dirname(wt), { recursive: true });
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'a');

// Capture console output of a command as JSON.
async function json(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (s) => lines.push(String(s));
  try {
    await fn();
  } finally {
    console.log = orig;
  }
  return JSON.parse(lines.join('\n'));
}

const dirs = [p.repo, sub, wt];
for (const [i, dir] of dirs.entries()) {
  const added = await json(() => runLearnPropose(`lesson ${i}`, dir, { json: true }));
  assert.equal(added.insight, `lesson ${i}`);
}
for (const dir of dirs) {
  const items = await json(() => runLearnList(dir, { json: true }));
  assert.equal(items.length, 3);
  assert.deepEqual(await json(() => runPlanList(dir, { json: true })), []);
  assert.deepEqual(await json(() => runFindingList(dir, { json: true })), []);
}

// State is external; nothing was created in the repo or the worktree.
assert.ok(fs.existsSync(statePath(resolveState(p.repo), 'learnings')));
for (const dir of [p.repo, wt]) {
  for (const name of ['.ai', '.nativ']) assert.ok(!fs.existsSync(path.join(dir, name)), name);
}
p.cleanup();
console.log('state callers c ok');
