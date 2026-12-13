// Job submit and the machine-wide lock: single flight, reuse, order, dead-owner takeover.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  submitJob, acquireTurn, jobLockPath, createJob, updateJob,
} from '../dist/modules/gate/index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'job-submit-'));
const home = path.join(tmp, 'home');
const jobsDir = path.join(tmp, 'state', 'jobs');
const base = {
  root: tmp, taskId: 't1', command: 'npm test', commit: 'abc', fingerprint: 'clean',
  timeoutMs: 1000, jobsDir,
};

const [a, b] = await Promise.all([
  Promise.resolve().then(() => submitJob(base)),
  Promise.resolve().then(() => submitJob(base)),
]);
assert.equal(a.job.id, b.job.id);
assert.deepEqual([a.joined, b.joined].sort(), [false, true]);

// Different uncommitted change or commit: not joined.
const dirty = submitJob({ ...base, fingerprint: 'f2' });
assert.equal(dirty.joined, false);
assert.notEqual(dirty.job.id, a.job.id);

// Passed job is reused only for the same key; failed and lost never.
updateJob(jobsDir, a.job.id, { status: 'passed', finishedAt: Date.now() });
const again = submitJob(base);
assert.equal(again.reused, true);
assert.equal(again.job.id, a.job.id);
assert.equal(submitJob({ ...base, commit: 'def' }).reused, false);
updateJob(jobsDir, a.job.id, { status: 'failed' });
assert.equal(submitJob(base).reused, false);
updateJob(jobsDir, a.job.id, { status: 'lost' });
assert.equal(submitJob(base).reused, false);

// Lock lives in the home; a dead owner is taken over; order is first come first served.
const lockDir = path.join(tmp, 'lockjobs');
const j1 = createJob(lockDir, { ...base, command: 'one' }, Date.now() - 5);
const j2 = createJob(lockDir, { ...base, command: 'two' }, Date.now());
const opts = { home, jobsDir: lockDir, pollMs: 10 };
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(jobLockPath(home), JSON.stringify({ pid: 999999, jobId: 'ghost' }));
const order = [];
const second = acquireTurn(j2.id, { ...opts, isAlive: (p) => p !== 999999 }).then((rel) => {
  order.push('two');
  rel();
});
await new Promise((r) => setTimeout(r, 50));
assert.deepEqual(order, []);
const release1 = await acquireTurn(j1.id, { ...opts, isAlive: (p) => p !== 999999 });
assert.ok(fs.existsSync(path.join(home, 'check.lock')));
order.push('one');
updateJob(lockDir, j1.id, { status: 'running', pid: process.pid, heartbeatAt: Date.now() });
release1();
await second;
assert.deepEqual(order, ['one', 'two']);
console.log('job-submit ok');
