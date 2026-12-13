// Starts a job worker that keeps running after the caller exits or is killed.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { assertJobId } from './job-worker.js';
import { jobLogPath, updateJob, type JobRecord } from './job-store.js';

export function startDetached(job: JobRecord, opts: { entry: string; jobsDir: string; cwd?: string }): number {
  assertJobId(job.id);
  const log = fs.openSync(jobLogPath(opts.jobsDir, job.id), 'a');
  const child = spawn(process.execPath, [opts.entry, 'job', 'run', job.id], {
    cwd: opts.cwd,
    detached: true,
    stdio: ['ignore', log, log],
    windowsHide: true,
  });
  fs.closeSync(log);
  child.unref();
  if (!child.pid) throw new Error(`Could not start the worker for job ${job.id}.`);
  updateJob(opts.jobsDir, job.id, { pid: child.pid });
  return child.pid;
}
