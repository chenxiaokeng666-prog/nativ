import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { ensureProjectId, registerProject, resolveState, worktreeDirFor }
  from '../src/modules/state/index.ts';
import { startCheckout } from '../src/app/task-shared.ts';
import { taskChanges } from '../src/core/activity/git-changes.ts';
import { fromToolCall } from '../src/core/activity/normalize.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wt-markers-'));
const home = path.join(tmp, 'home');
fs.mkdirSync(home);
process.env.NATIV_HOME = home;
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' }).toString();
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
git(repo, 'init', '-q');
git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'first');
registerProject(home, ensureProjectId(repo), repo);
const loc = resolveState(repo, { home });
assert.equal(loc.mode, 'external');
const wt = worktreeDirFor(loc, 'x1');
fs.mkdirSync(path.dirname(wt), { recursive: true });
git(repo, 'worktree', 'add', '-q', wt, '-b', 'agent/x1');

const checks = {
  startCheckoutUsesExternalWorktree() {
    assert.equal(startCheckout(repo, 'x1').toLowerCase(), wt.toLowerCase());
    assert.equal(startCheckout(repo, 'nope'), repo);
  },
  async taskChangesScopesToExternalWorktree() {
    fs.writeFileSync(path.join(wt, 'a.txt'), 'hi\n');
    const changes = await taskChanges(repo, 'x1');
    assert.equal(changes.scope, 'worktree');
    assert.ok(changes.files.some((f) => f.path === 'a.txt'));
  },
  taskRefReadsExternalWorktree() {
    const cwd = path.join(wt, 'src');
    fs.mkdirSync(cwd);
    const ev = fromToolCall({ name: 'Bash' }, { root: repo, runId: 'r', cwd });
    assert.equal(ev.task?.id, 'x1');
    assert.equal(ev.task?.via, 'worktree');
  },
};

for (const [name, fn] of Object.entries(checks)) {
  await fn();
  console.log(`ok ${name}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('worktree markers external ok');
