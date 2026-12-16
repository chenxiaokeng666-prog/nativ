import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { completeTask } from '../dist/app/task-complete.js';
import { resolveState, worktreeDirFor } from '../dist/modules/state/index.js';

console.log('--- Gate false-pass tests ---');

const sh = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'ignore' });
const made = [];

function makeRepo(task, git = true) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-false-pass-'));
  made.push(repo);
  if (git) {
    sh(repo, 'init', '-q');
    sh(repo, 'config', 'user.email', 't@t.t');
    sh(repo, 'config', 'user.name', 't');
    fs.writeFileSync(path.join(repo, '.gitignore'), '.ai/\n.worktrees/\n');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
    sh(repo, 'add', '-A');
    sh(repo, 'commit', '-q', '-m', 'init');
  }
  fs.mkdirSync(path.join(repo, '.ai'));
  const plan = {
    projectName: 'fp', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    lastUpdated: new Date().toISOString(),
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [{
      id: 'task-x', title: 'X', assignedSubagent: 'backend', dependencies: [],
      status: 'in_progress', notes: '', ...task,
    }] }],
  };
  fs.writeFileSync(path.join(repo, '.ai', 'master_plan.json'), JSON.stringify(plan));
  return repo;
}

const status = (repo) => JSON.parse(
  fs.readFileSync(path.join(repo, '.ai', 'master_plan.json'), 'utf8'),
).milestones[0].tasks[0].status;

const pass = { verificationCommand: 'node -e "process.exit(0)"' };

try {
  const same = makeRepo({ targetFiles: ['a.txt'], ...pass });
  const refused = await completeTask({ taskId: 'task-x', root: same, isolation: 'none' });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'no_change');
  assert.match(refused.reason, /a\.txt/);
  assert.equal(status(same), 'in_progress');
  console.log('  ok unchanged target files are refused');

  fs.writeFileSync(path.join(same, 'a.txt'), 'two\n');
  const done = await completeTask({ taskId: 'task-x', root: same, isolation: 'none' });
  assert.equal(done.ok, true, JSON.stringify(done));
  console.log('  ok an uncommitted edit passes');

  const noCheck = makeRepo({ targetFiles: ['a.txt'], verificationCommand: 'none', verificationKind: 'integration' });
  const basic = await completeTask({ taskId: 'task-x', root: noCheck, isolation: 'none' });
  assert.equal(basic.code, 'skip_blocked', JSON.stringify(basic));
  assert.match(basic.reason, /no real check/);
  console.log('  ok a missing real check is reported before a missing change');

  const empty = makeRepo({ targetFiles: [], ...pass });
  assert.equal((await completeTask({ taskId: 'task-x', root: empty, isolation: 'none' })).ok, true);
  const plain = makeRepo({ targetFiles: ['a.txt'], ...pass }, false);
  assert.equal((await completeTask({ taskId: 'task-x', root: plain, isolation: 'none' })).ok, true);
  console.log('  ok empty targets and non-git folders skip the check');

  const wt = makeRepo({
    targetFiles: ['a.txt', 'b.txt'],
    verificationCommand: 'node -e "require(\'fs\').readFileSync(\'b.txt\')"',
  });
  const dir = worktreeDirFor(resolveState(wt), 'task-x');
  sh(wt, 'worktree', 'add', '-q', '-b', 'agent/x', dir);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'wt\n');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'b\n');
  const viaWt = await completeTask({ taskId: 'task-x', root: wt, isolation: 'none' });
  assert.equal(viaWt.ok, true, JSON.stringify(viaWt));
  console.log('  ok the worktree is checked, not the main checkout');
} finally {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true });
}
console.log('--- Gate false-pass tests passed ---');
