// Milestone archive runs its suite as a background job: reuse, fingerprint, failure, lost, pending.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { archiveMilestones, ArchiveRefusal } from '../dist/core/milestone-archive.js';
import { runJob, updateJob } from '../dist/modules/gate/index.js';

console.log('--- Archive suite job ---');
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-archive-job-')));
process.env.GIT_CEILING_DIRECTORIES = path.dirname(dir);
const home = path.join(dir, 'home');
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'ignore' });
git('init', '-q');
git('config', 'user.email', 't@t.t');
git('config', 'user.name', 't');
fs.writeFileSync(path.join(dir, '.gitignore'), '.ai/\n.nativ/\nruns.txt\nhome/\n');
fs.mkdirSync(path.join(dir, '.ai'));
const task = (id) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'completed', verificationCommand: 'none', notes: '',
});
const planFile = path.join(dir, '.ai', 'master_plan.json');
const writePlan = () => fs.writeFileSync(planFile, JSON.stringify({
  version: '1.0.0', projectName: 'aj', lastUpdated: new Date().toISOString(),
  overallStatus: 'in_progress', activeMilestoneId: 'm2',
  milestones: [
    { id: 'm1', name: 'One', status: 'completed', tasks: [task('t1')] },
    { id: 'm2', name: 'Two', status: 'in_progress', tasks: [{ ...task('t2'), status: 'pending' }] },
  ],
}));
writePlan();
git('add', '-A');
git('commit', '-qm', 'base');

const runsFile = path.join(dir, 'runs.txt');
const runs = () => (fs.existsSync(runsFile) ? fs.readFileSync(runsFile, 'utf8').length : 0);
const bump = `require('fs').appendFileSync('runs.txt','x')`;
const cmd = (body) => `node -e "${body}" FAKESUITE`;
let starts = 0;
const running = [];
const deps = {
  pollMs: 30,
  onJob: () => {},
  start: (job, jobsDir) => {
    starts += 1;
    running.push(runJob(job.id, { jobsDir, home, pollMs: 20 }));
  },
};
const archive = (check, extra = {}) => archiveMilestones(
  dir, { ids: ['m1'], summaries: { m1: 'done' }, check, ...extra }, { ...deps, ...extra.deps },
);
const reset = () => { writePlan(); };

// A passing job archives; the same commit and tree afterwards reuses it without a rerun.
const good = cmd(bump);
const first = await archive(good);
assert.equal(first.archived.length, 1);
assert.equal(starts, 1);
assert.equal(runs(), 1);
reset();
const second = await archive(good);
assert.equal(second.archived.length, 1);
assert.equal(starts, 1, 'reused, not restarted');
assert.equal(runs(), 1);

// Same commit, different uncommitted change (an untracked file): not reused.
reset();
fs.writeFileSync(path.join(dir, 'extra.txt'), 'new');
await archive(good);
assert.equal(starts, 2);
assert.equal(runs(), 2);
fs.rmSync(path.join(dir, 'extra.txt'));

// A failing job refuses with today's wording and archives nothing.
reset();
await assert.rejects(
  () => archive(cmd(`console.log('MARKER-BAD');process.exit(2)`)),
  (e) => e instanceof ArchiveRefusal && /The test suite failed/.test(e.message)
    && e.message.includes('MARKER-BAD'),
);
assert.equal(JSON.parse(fs.readFileSync(planFile, 'utf8')).milestones[0].archived, undefined);

// A wait that runs out refuses and names the job id with the wait command.
let seen = null;
await assert.rejects(
  () => archive(cmd(`${bump};setTimeout(()=>{},1500)`), {
    deps: { waitMs: 100, onJob: (id) => { seen = id; } },
  }),
  (e) => e instanceof ArchiveRefusal && seen && e.message.includes(`nativ job wait ${seen}`),
);

// A lost job refuses and names the job id.
let lostId = null;
await assert.rejects(
  () => archive(cmd(`${bump};setTimeout(()=>{},50)`), {
    deps: {
      onJob: (id) => { lostId = id; },
      start: (job, jobsDir) => updateJob(jobsDir, job.id, { status: 'running', pid: 999999 }),
      isAlive: () => false,
    },
  }),
  (e) => e instanceof ArchiveRefusal && lostId && e.message.includes(lostId),
);

// Wait for every started job so none holds the folder when it is removed.
await Promise.allSettled(running);
fs.rmSync(dir, { recursive: true, force: true });
console.log('Archive suite job checks passed.');
