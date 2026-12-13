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

const hb = mk(q('setTimeout(()=>{},600)'));
const first = runJob(hb.id, deps);
await new Promise((r) => setTimeout(r, 250));
const t1 = readJob(jobsDir, hb.id).heartbeatAt;
await new Promise((r) => setTimeout(r, 200));
assert.ok(readJob(jobsDir, hb.id).heartbeatAt > t1);
await first;

await assert.rejects(runJob('../evil', deps), /Invalid job id/);

// Detached: a parent script starts the worker, then is killed; the result still lands.
const fakeEntry = path.join(tmp, 'entry.mjs');
const jobFile = JSON.stringify(path.join(tmp, 'x'));
fs.writeFileSync(fakeEntry, `
import fs from 'node:fs';
const id = process.argv[4];
await new Promise((r) => setTimeout(r, 500));
fs.writeFileSync(${jobFile}.replace('x', id), 'done');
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
for (let i = 0; i < 60 && !fs.existsSync(marker); i++) await new Promise((r) => setTimeout(r, 100));
assert.ok(fs.existsSync(marker), 'detached worker finished after parent was killed');
assert.ok(readJob(jobsDir, det.id).pid > 0);
assert.equal(typeof startDetached, 'function');
fs.rmSync(tmp, { recursive: true, force: true });
console.log('job-worker ok');
