// Gate timeout wiring: task add, the runner gate, and the milestone archive suite limit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (rel) => import(pathToFileURL(path.join(repo, 'dist', rel)).href);
const tmpBase = fs.realpathSync(os.tmpdir());
// The temp folder may sit inside a larger repo; a fixture must only see its own.
process.env.GIT_CEILING_DIRECTORIES = tmpBase;
const made = [];

const { runTaskAdd } = await dist('commands/task/task-add.js');
const { runMilestoneArchive } = await dist('commands/milestone.js');
const { archiveMilestones, suiteLimit } = await dist('core/milestone-archive.js');
const { runTaskVerificationStep } = await dist('runner/run-lifecycle.js');

const sleep = 'node -e "setTimeout(()=>{},20000)"';
const quick = 'node -e "process.exit(0)"';
const failing = 'node -e "process.exit(3)"';

const tempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(tmpBase, prefix));
  made.push(dir);
  return dir;
};
const planFile = (dir) => path.join(dir, '.ai', 'master_plan.json');
const readPlan = (dir) => JSON.parse(fs.readFileSync(planFile(dir), 'utf8'));

function emptyPlan(milestones) {
  return {
    version: '1.0.0', projectName: 'vtw', lastUpdated: '2026-01-01T00:00:00.000Z',
    overallStatus: 'in_progress', activeMilestoneId: 'm1', milestones,
  };
}

/** Runs fn with console output captured; resets exitCode so each case starts clean. */
async function quietly(fn) {
  const out = [];
  const saved = { log: console.log, error: console.error };
  console.log = (...args) => out.push(args.join(' '));
  console.error = (...args) => out.push(args.join(' '));
  process.exitCode = undefined;
  try {
    const result = await fn();
    return { result, exitCode: process.exitCode, out };
  } finally {
    console.log = saved.log;
    console.error = saved.error;
    process.exitCode = undefined;
  }
}

// ── 1. task add accepts only 1 000 to 3 600 000 ─────────────────────────────
console.log('--- task add --verify-timeout ---');
{
  const dir = tempDir('nativ-vtw-add-');
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.writeFileSync(planFile(dir), JSON.stringify(emptyPlan([{ id: 'm1', name: 'One', status: 'in_progress', tasks: [] }])));

  // The MCP tool passes its verifyTimeoutMs as this same verifyTimeout option.
  const ok = await quietly(() => runTaskAdd('Timed', dir, { verifyTimeout: 5000, json: true }));
  assert.equal(ok.exitCode, undefined, 'a valid limit is accepted');
  assert.equal(readPlan(dir).milestones[0].tasks[0].verifyTimeoutMs, 5000);
  console.log('  ok accepts 5000 and stores verifyTimeoutMs');

  for (const bad of [999, 3_600_001, 1.5, Number.NaN]) {
    const before = fs.readFileSync(planFile(dir), 'utf8');
    const refused = await quietly(() => runTaskAdd('Bad', dir, { verifyTimeout: bad, json: true }));
    assert.equal(refused.exitCode, 1, `refused: ${bad}`);
    assert.ok(refused.out.join('\n').includes('from 1000 to 3600000'), 'plain sentence names the range');
    assert.equal(fs.readFileSync(planFile(dir), 'utf8'), before, `plan unchanged for ${bad}`);
  }
  console.log('  ok refuses 999, 3600001, 1.5 and NaN with a plain sentence');
}

// ── 2. runner gate: a timeout is a timeout, never a pass ────────────────────
console.log('--- runner gate timeout ---');
async function runnerStep(command, verifyTimeoutMs) {
  const dir = tempDir('nativ-vtw-run-');
  fs.mkdirSync(path.join(dir, '.ai'));
  const task = {
    id: 'task-01', title: 'T', description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: [], status: 'in_progress', verificationCommand: command, verifyTimeoutMs, notes: '',
  };
  fs.writeFileSync(planFile(dir), JSON.stringify(emptyPlan([{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }])));
  const record = { taskId: 'task-01', worktreeDir: dir, status: 'running', verification: null };
  const outcome = await runTaskVerificationStep(dir, { record }, task, () => {}, () => {});
  return { outcome, verification: record.verification };
}
{
  const slow = await runnerStep(sleep, 1000);
  assert.equal(slow.outcome, 'timeout');
  assert.notEqual(slow.outcome, 'pass', 'a timed-out check is never a pass');
  assert.equal(slow.verification.success, false);
  assert.match(slow.verification.error, /^Verification timed out after \d+m \d+s \(limit from task\)$/);
  console.log('  ok timeout outcome, not pass, names the task limit');

  assert.equal((await runnerStep(quick, 1000)).outcome, 'pass');
  assert.equal((await runnerStep(failing, 1000)).outcome, 'fail');
  console.log('  ok quick check passes and a failing check is a plain fail');
}

// ── 3. milestone archive suite limit and "Not archived" message ─────────────
console.log('--- milestone archive timeout ---');
const git = (dir, ...args) => {
  const res = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
};
function archiveFixture(config) {
  const dir = tempDir('nativ-vtw-archive-');
  fs.mkdirSync(path.join(dir, '.ai'));
  const done = {
    id: 'task-01', title: 'T', description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
    status: 'completed', verificationCommand: 'none', notes: '',
  };
  const milestones = [{ id: 'm1', name: 'One', status: 'completed', tasks: [done] }];
  fs.writeFileSync(planFile(dir), JSON.stringify(emptyPlan(milestones), null, 2));
  fs.writeFileSync(path.join(dir, '.gitignore'), '.ai/\n.nativ/\n');
  if (config) {
    fs.mkdirSync(path.join(dir, '.nativ'));
    fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config));
  }
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'init');
  return dir;
}
const request = (timeout) => ({ ids: ['m1'], summaries: { m1: 'done' }, check: sleep, timeout });
{
  assert.deepEqual(suiteLimit(tmpBase, 'npm test'), { ms: 1_800_000, source: 'full-suite default' });
  assert.deepEqual(suiteLimit(tmpBase, 'node x.mjs'), { ms: 1_800_000, source: 'full-suite default' });
  assert.deepEqual(suiteLimit(tmpBase, 'npm test', 4000), { ms: 4000, source: 'flag' });
  console.log('  ok default is 1 800 000 ms and --timeout wins');

  const dir = archiveFixture();
  const before = fs.readFileSync(planFile(dir), 'utf8');
  const result = await archiveMilestones(dir, request(1000));
  assert.deepEqual(result.timedOut, { ms: 1000, source: 'flag' });
  assert.equal(result.archived.length, 0, 'nothing archived on a timeout');
  assert.equal(fs.readFileSync(planFile(dir), 'utf8'), before, 'plan unchanged');
  assert.equal(fs.existsSync(path.join(dir, '.ai', 'archive')), false, 'no archive file written');
  console.log('  ok timeout archives nothing and is not thrown as a failure');

  const cliDir = archiveFixture();
  const cli = await quietly(() => runMilestoneArchive('m1', cliDir, { summary: 'done', check: sleep, timeout: 1000 }));
  const line = 'Not archived: the suite timed out after 0m 1s (limit from flag). Nothing changed; run it again.';
  assert.ok(cli.out.some((l) => l.includes(line)), 'prints the design message');
  assert.equal(cli.exitCode, undefined, 'a timeout keeps the exit code clean');
  console.log('  ok CLI prints the "Not archived" message with no failure exit code');

  const cfgDir = archiveFixture({ verify: { timeoutMs: 1000 } });
  const fromConfig = await archiveMilestones(cfgDir, { ids: ['m1'], summaries: { m1: 'done' }, check: sleep });
  assert.deepEqual(fromConfig.timedOut, { ms: 1000, source: 'config' });
  console.log('  ok verify.timeoutMs from config is used when no flag is given');
}

for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
console.log('\nverify timeout wiring: all checks passed');
