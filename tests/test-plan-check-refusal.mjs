import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { runTaskAdd } from '../src/commands/task/task-add.ts';
import { runTaskStart } from '../src/commands/task/task-lifecycle.ts';

console.log('--- task add and task start refuse what the plan check rejects ---');

const BAD_VERIFY = 'node tests/test-missing.mjs';

function task(id, extra = {}) {
  return {
    id, title: `Task ${id}`, description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: [], status: 'pending', verificationCommand: '', notes: '', ...extra,
  };
}

function makeProject(tasks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plan-refusal-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  const milestone = { id: 'm1', name: 'One', status: 'in_progress', tasks };
  const plan = {
    version: '1.0.0', projectName: 'refusal', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm1', milestones: [milestone],
  };
  fs.writeFileSync(planFile(dir), JSON.stringify(plan, null, 2));
  return dir;
}

const planFile = (dir) => path.join(dir, '.ai', 'master_plan.json');
const readPlan = (dir) => fs.readFileSync(planFile(dir), 'utf8');

// Collects console.error lines and the exit code while fn runs.
async function capture(fn) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.join(' '));
  const savedCode = process.exitCode;
  process.exitCode = 0;
  try {
    const result = await fn();
    return { result, err: lines.join('\n'), code: process.exitCode };
  } finally {
    console.error = original;
    process.exitCode = savedCode;
  }
}

const dirs = [];
try {
  // task start refuses a task whose verify runs an untracked test outside its targetFiles.
  const startDir = makeProject([task('task-1', { verificationCommand: BAD_VERIFY })]);
  dirs.push(startDir);
  const before = readPlan(startDir);
  const start = await capture(() => runTaskStart('task-1', startDir));
  assert.equal(start.code, 1, 'start must fail');
  assert.match(start.err, /\[verify-test-scope\]/, 'names the rule id');
  assert.match(start.err, /runs tests\/test-missing\.mjs, which is not in targetFiles/);
  assert.equal(readPlan(startDir), before, 'start writes nothing');

  // A clean task still starts.
  const okDir = makeProject([task('task-1', { verificationCommand: 'npm test' })]);
  dirs.push(okDir);
  const ok = await capture(() => runTaskStart('task-1', okDir));
  assert.equal(ok.code, 0, ok.err);
  assert.match(readPlan(okDir), /"in_progress"/);

  // task add refuses and leaves the plan untouched.
  const addDir = makeProject([task('task-1')]);
  dirs.push(addDir);
  const addBefore = readPlan(addDir);
  const add = await capture(() => runTaskAdd('Bad task', addDir, { verify: BAD_VERIFY }));
  assert.equal(add.result, null);
  assert.equal(add.code, 1);
  assert.match(add.err, /\[verify-test-scope\]/);
  assert.equal(readPlan(addDir), addBefore, 'add writes nothing');

  // The same test in targetFiles passes the check.
  const good = await capture(() => runTaskAdd('Good task', addDir, {
    verify: BAD_VERIFY, files: ['tests/test-missing.mjs'],
  }));
  assert.equal(good.code, 0, good.err);
  assert.ok(good.result?.task.id);

  // Without a terminal the override is refused, like --no-verify.
  if (!(process.stdin.isTTY && process.stdout.isTTY)) {
    const env = { ...process.env };
    delete process.env.NATIV_HEADLESS_OVERRIDE;
    delete process.env.NATIV_CI_OVERRIDE;
    try {
      const before2 = readPlan(startDir);
      const s = await capture(() => runTaskStart('task-1', startDir, { skipPlanCheck: true }));
      assert.equal(s.code, 1);
      assert.match(s.err, /--skip-plan-check needs an interactive terminal/);
      assert.equal(readPlan(startDir), before2);
      const a = await capture(() => runTaskAdd('Bad', addDir, { verify: BAD_VERIFY, skipPlanCheck: true }));
      assert.equal(a.result, null);
      assert.match(a.err, /--skip-plan-check needs an interactive terminal/);
    } finally {
      Object.assign(process.env, env);
    }
  }
  console.log('✔ plan-check refusal holds');
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
