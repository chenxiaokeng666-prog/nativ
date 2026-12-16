// Job worker and detached start: pass, fail, timeout, heartbeat, survive a killed parent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  runJob, createJob, readJob, jobLogPath, jobLockPath, startDetached,
} from '../dist/modules/gate/index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'job-worker-'));
const home = path.join(tmp, 'home');
const jobsDir = path.join(tmp, 'jobs');
fs.mkdirSync(jobsDir, { recursive: true });
const deps = { home, jobsDir, pollMs: 10, heartbeatMs: 50 };
const mk = (command, timeoutMs = 20000) => createJob(jobsDir, {
  root: tmp, command, commit: 'c', fingerprint: command, timeoutMs,
});
const q = (s) => `node -e "${s}"`;

const ok = await runJob(mk(q("console.log('hello-out')")).id, deps);
assert.equal(ok.status, 'passed');
assert.match(fs.readFileSync(jobLogPath(jobsDir, ok.id), 'utf8'), /hello-out/);

const bad = await runJob(mk(q('process.exit(3)')).id, deps);
assert.equal(bad.status, 'failed');
assert.equal(bad.exitCode, 3);

const slow = await runJob(mk(q('setTimeout(()=>{},30000)'), 400).id, deps);
assert.equal(slow.status, 'failed');
assert.match(fs.readFileSync(jobLogPath(jobsDir, slow.id), 'utf8'), /timeout/);
assert.ok(!fs.existsSync(jobLockPath(home)));

// Poll a condition up to a deadline so slow machines do not flake the test.
const waitFor = async (check, what, deadlineMs = 3000) => {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    const value = check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail(`timed out waiting for ${what}`);
};

const hb = mk(q('setTimeout(()=>{},4000)'));
const first = runJob(hb.id, deps);
const t1 = await waitFor(() => readJob(jobsDir, hb.id).heartbeatAt, 'first heartbeat');
await waitFor(() => readJob(jobsDir, hb.id).heartbeatAt > t1, 'heartbeat to advance');
assert.equal(readJob(jobsDir, hb.id).status, 'running');
assert.ok(readJob(jobsDir, hb.id).heartbeatAt > t1);
await first;

// A queued job keeps its heartbeat while a live owner holds the lock.
const lockFile = jobLockPath(home);
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(lockFile, JSON.stringify({ pid: 999999, jobId: 'jother' }));
const qj = mk(q('0'));
const waiting = runJob(qj.id, { ...deps, isAlive: () => true });
const q1 = await waitFor(() => readJob(jobsDir, qj.id).heartbeatAt, 'queued heartbeat');
await waitFor(() => readJob(jobsDir, qj.id).heartbeatAt > q1, 'queued heartbeat to advance');
assert.ok(readJob(jobsDir, qj.id).heartbeatAt > q1);
assert.equal(readJob(jobsDir, qj.id).status, 'queued');
fs.rmSync(lockFile, { force: true });
assert.equal((await waiting).status, 'passed');

// A waiting job whose heartbeat stopped reads as lost, by stale beat or by dead pid.
const { effectiveStatus } = await import('../dist/core/jobs/job-store.js');
const stale = { ...readJob(jobsDir, qj.id), status: 'queued', pid: null, heartbeatAt: 1 };
assert.equal(effectiveStatus(stale, Date.now(), () => true), 'lost');
const deadPid = { ...stale, pid: 4242, heartbeatAt: Date.now() };
assert.equal(effectiveStatus(deadPid, Date.now(), () => false), 'lost');
assert.equal(effectiveStatus(deadPid, Date.now(), () => true), 'queued');

await assert.rejects(runJob('../evil', deps), /Invalid job id/);

// Detached: a parent script starts the worker, then is killed; the result still lands.
const fakeEntry = path.join(tmp, 'entry.mjs');
const markerDir = JSON.stringify(tmp);
fs.writeFileSync(fakeEntry, `
import fs from 'node:fs';
import path from 'node:path';
const id = process.argv[4];
await new Promise((r) => setTimeout(r, 500));
fs.writeFileSync(path.join(${markerDir}, id), 'done');
`);
const det = mk('none');
const parent = path.join(tmp, 'parent.mjs');
const gateUrl = new URL('../dist/modules/gate/index.js', import.meta.url).href;
fs.writeFileSync(parent, `
import { startDetached } from ${JSON.stringify(gateUrl)};
const job = ${JSON.stringify(det)};
const pid = startDetached(job, { entry: ${JSON.stringify(fakeEntry)}, jobsDir: ${JSON.stringify(jobsDir)} });
console.log('pid ' + pid);
setInterval(() => {}, 1000);
`);
const p = spawn(process.execPath, [parent], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => p.stdout.once('data', r));
p.kill('SIGKILL');
const marker = path.join(tmp, det.id);
for (let i = 0; i < 300 && !fs.existsSync(marker); i++) await new Promise((r) => setTimeout(r, 100));
assert.ok(fs.existsSync(marker), 'detached worker finished after parent was killed');
assert.ok(readJob(jobsDir, det.id).pid > 0);
assert.equal(typeof startDetached, 'function');

// Handlers: status, wait and list on stored jobs.
const { runJobStatus, runJobWait, runJobList } = await import('../dist/commands/job.js');
const { updateJob } = await import('../dist/modules/gate/index.js');
const quiet = async (fn) => {
  const log = console.log; const err = console.error; const out = [];
  console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => out.push(a.join(' '));
  process.exitCode = 0;
  try { await fn(); } finally { console.log = log; console.error = err; }
  const code = process.exitCode; process.exitCode = 0;
  return { code, text: out.join('\n') };
};
const jd = fs.mkdtempSync(path.join(os.tmpdir(), 'job-cmd-'));
const mkj = () => createJob(jd, { root: jd, command: 'x', commit: 'abc12345', fingerprint: 'f', timeoutMs: 1 });
const opts = { jobsDir: jd, pollMs: 10, isAlive: () => true };
const jp = updateJob(jd, mkj().id, { status: 'passed', exitCode: 0 });
const jf = updateJob(jd, mkj().id, { status: 'failed', exitCode: 2 });
const jr = updateJob(jd, mkj().id, { status: 'running', pid: 1, heartbeatAt: Date.now() });
const jl = updateJob(jd, mkj().id, { status: 'running', pid: 1, heartbeatAt: Date.now() });
const dead = { ...opts, isAlive: (p) => p !== 1 || false };
assert.equal((await quiet(() => runJobWait(jp.id, opts))).code, 0);
assert.equal((await quiet(() => runJobWait(jf.id, opts))).code, 1);
const to = await quiet(() => runJobWait(jr.id, { ...opts, timeout: '0.05' }));
assert.equal(to.code, 2);
assert.equal(readJob(jd, jr.id).status, 'running');
const lost = await quiet(() => runJobWait(jl.id, dead));
assert.equal(lost.code, 1);
assert.match(lost.text, /stopped without a result/);
const st = await quiet(() => runJobStatus(jp.id, { ...opts, json: true }));
assert.equal(JSON.parse(st.text).status, 'passed');
const nope = await quiet(() => runJobStatus('jnope1', opts));
assert.equal(nope.code, 1);
assert.equal(nope.text.split('\n').length, 1);
const ls = await quiet(() => runJobList({ ...opts, json: true }));
assert.equal(JSON.parse(ls.text).length, 4);
fs.rmSync(jd, { recursive: true, force: true });
fs.rmSync(tmp, { recursive: true, force: true });
console.log('job-worker ok');
