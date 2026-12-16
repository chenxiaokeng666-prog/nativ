// End to end: a killed caller leaves the job running; two completes share one run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { completeTask } from '../dist/app/task-complete.js';
import { listJobs } from '../dist/modules/gate/index.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const self = fileURLToPath(import.meta.url);
const gateIndex = pathToFileURL(path.resolve(path.dirname(self), '../dist/modules/gate/index.js')).href;
const [, , mode, dir, home] = process.argv;
const slow = `node -e "require('fs').appendFileSync('runs.txt','x');setTimeout(()=>{},2500)" FAKESUITE`;
const isFullSuite = (c) => (c ?? '').includes('FAKESUITE');

// Starts the job worker in its own process, outside the caller's lifetime.
function startOutside(job, jobsDir, homeDir) {
  const code = `import('${gateIndex}').then((m) => m.runJob(${JSON.stringify(job.id)},`
    + `{ jobsDir: ${JSON.stringify(jobsDir)}, home: ${JSON.stringify(homeDir)}, pollMs: 20 }))`;
  const child = spawn(process.execPath, ['-e', code], {
    detached: true, stdio: 'ignore', windowsHide: true,
  });
  child.unref();
}

if (mode === 'child') {
  const start = (job, jobsDir) => startOutside(job, jobsDir, home);
  process.env.NATIV_AGENT_ID = 'child';
  const jobDeps = { isFullSuite, pollMs: 50, start };
  await completeTask({ taskId: 'one', root: dir, jobDeps, isolation: 'none' });
  process.exit(0);
}

console.log('--- Job end to end ---');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-job-e2e-'));
const homeDir = path.join(root, 'home');
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
git('init', '-q');
git('config', 'user.email', 't@t.t');
git('config', 'user.name', 't');
fs.writeFileSync(path.join(root, 'a.txt'), 'one');
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['a.txt', 'runs.txt'], status: 'in_progress', verificationCommand: slow + ' ' + id,
});
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'e2e', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task('one'), task('two')] }],
}));
git('add', '-A');
git('commit', '-qm', 'base');
fs.writeFileSync(path.join(root, 'a.txt'), 'edited');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = check();
    if (v) return v;
    await sleep(100);
  }
  return null;
}
const runsFile = path.join(root, 'runs.txt');
const runs = () => (fs.existsSync(runsFile) ? fs.readFileSync(runsFile, 'utf8').length : 0);
const allJobs = () => listJobs(statePath(resolveState(root), 'jobsDir'));
const finished = () => allJobs().find((j) => j.status === 'passed' || j.status === 'failed');

// Kill the caller once the check runs; the job must finish and record its result.
const caller = spawn(process.execPath, [self, 'child', root, homeDir], { stdio: 'ignore' });
assert.ok(await until(() => runs() > 0, 20000), 'the suite command started');
caller.kill('SIGKILL');
await new Promise((r) => caller.once('exit', r));
const done = await until(finished, 30000);
assert.ok(done, 'the job recorded a result after the caller died');
assert.equal(done.status, 'passed');
assert.equal(runs(), 1);

// Two concurrent completes of one task share one suite run.
let starts = 0;
const deps = {
  isFullSuite,
  pollMs: 50,
  start: (job, jobsDir) => {
    starts += 1;
    startOutside(job, jobsDir, homeDir);
  },
};
process.env.NATIV_AGENT_ID = 'parent';
const complete = () => completeTask({ taskId: 'two', root, jobDeps: deps, isolation: 'none' });
const both = await Promise.all([complete(), complete()]);
assert.ok(both.some((r) => r.ok), JSON.stringify(both));
assert.equal(starts, 1);
assert.equal(runs(), 2);

console.log('Job end to end OK');
