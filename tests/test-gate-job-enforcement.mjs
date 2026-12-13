// A job-run full-suite check keeps code-shape enforcement and records its isolation mode.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { completeTask } from '../dist/app/task-complete.js';
import { runJob, jobKey, listJobs } from '../dist/modules/gate/index.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

console.log('--- Gate job enforcement ---');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-gate-enf-'));
const home = path.join(dir, 'home');
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
git('init', '-q');
git('config', 'user.email', 't@t.t');
git('config', 'user.name', 't');
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify({ codeStyle: { mode: 'block' } }));
fs.writeFileSync(path.join(dir, 'a.mjs'), 'export const a = 1;\n');
const command = `node -e "process.exit(0)" FAKESUITE`;
const mk = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['a.mjs'], status: 'in_progress', verificationCommand: command,
});
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify({
  version: '1.0.0', projectName: 'ge', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [mk('shape')] }],
}));
git('add', '-A');
git('commit', '-qm', 'base');
fs.writeFileSync(path.join(dir, 'a.mjs'), `export const a = '${'x'.repeat(150)}';\n`);

const deps = {
  isFullSuite: (c) => (c ?? '').includes('FAKESUITE'),
  pollMs: 50,
  start: (job, jobsDir) => { void runJob(job.id, { jobsDir, home, pollMs: 20 }); },
};
process.env.NATIV_AGENT_ID = 'a1';
const res = await completeTask({ taskId: 'shape', root: dir, jobDeps: deps, isolation: 'none' });
assert.equal(res.ok, false, 'code-shape issue fails a job-run task');
assert.equal(res.code, 'verify_failed');

const jobs = listJobs(statePath(resolveState(dir), 'jobsDir'));
assert.equal(jobs.length, 1);
const job = jobs[0];
assert.equal(job.isolation, 'none');
assert.equal(job.ranIsolation, 'none');
assert.notEqual(jobKey(dir, 'c', 'f', 'cmd', 'none'), jobKey(dir, 'c', 'f', 'cmd', 'clean'));

console.log('Gate job enforcement OK');
