// Worktree git failures are reported, and the providers refresh validates its provider field.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { describeWorktrees } from '../dist/server/routes/worktree-routes.js';
import { handleProviders } from '../dist/server/routes/settings-routes.js';

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n${err.stack ?? err}`);
  }
}

// The base is the main checkout's own branch, so a git failure needs a branch with no commit yet.
function makeRepo({ commit }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-route-gaps-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: null, milestones: [] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  const run = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  if (commit) run('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'init');
  return dir;
}

console.log('studio route gaps');

await test('worktree reports a git failure instead of zero counts', async () => {
  const dir = makeRepo({ commit: false });
  try {
    const [wt] = await describeWorktrees(dir);
    assert.match(wt.gitError, /git failed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

await test('worktree has no error when git answers', async () => {
  const dir = makeRepo({ commit: true });
  try {
    const [wt] = await describeWorktrees(dir);
    assert.equal(wt.gitError, null);
    assert.equal(wt.aheadOfDev, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

await test('providers refresh rejects an unknown provider', async () => {
  await assert.rejects(
    () => handleProviders('.', true, {}, { provider: 'nope' }),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR',
  );
});

if (failures) process.exit(1);
