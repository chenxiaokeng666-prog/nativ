// nativ job run|status|wait|list: background check jobs.
import fs from 'node:fs';
import {
  effectiveStatus, jobLogPath, listJobs, readJob, runJob, type JobRecord, type JobStatus,
} from '../modules/gate/index.js';
import { resolveState, statePath } from '../modules/state/index.js';

export interface JobOptions {
  json?: boolean;
  timeout?: string;
  jobsDir?: string;
  isAlive?: (pid: number) => boolean;
  pollMs?: number;
}

const LOG_LINES = 5;

function defaultAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function dirOf(o: JobOptions): string {
  return o.jobsDir ?? statePath(resolveState(process.cwd()), 'jobsDir');
}

function statusOf(job: JobRecord, o: JobOptions): JobStatus {
  return effectiveStatus(job, Date.now(), o.isAlive ?? defaultAlive);
}

function lastLines(dir: string, id: string): string[] {
  const file = jobLogPath(dir, id);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-LOG_LINES);
}

function ageText(job: JobRecord): string {
  const secs = Math.max(0, Math.round((Date.now() - job.createdAt) / 1000));
  return `${secs}s ago`;
}

function lostText(job: JobRecord): string {
  return `Job ${job.id} stopped without a result. Run the check again to get one.`;
}

function unknown(id: string): void {
  console.error(`No job with id ${id}.`);
  process.exitCode = 1;
}

function describe(job: JobRecord, status: JobStatus, dir: string) {
  return {
    id: job.id, status, commit: job.commit, taskId: job.taskId, command: job.command,
    createdAt: job.createdAt, exitCode: job.exitCode, log: lastLines(dir, job.id),
  };
}

export async function runJobRun(id: string, options: JobOptions = {}) {
  const jobsDir = dirOf(options);
  return runJob(id, { jobsDir });
}

export function runJobStatus(id: string, options: JobOptions = {}) {
  const dir = dirOf(options);
  const job = readJob(dir, id);
  if (!job) return unknown(id);
  const status = statusOf(job, options);
  const info = describe(job, status, dir);
  if (options.json) {
    console.log(JSON.stringify(info, null, 2));
    return info;
  }
  console.log(`Job ${job.id}: ${status} (commit ${job.commit.slice(0, 8)}, ${ageText(job)})`);
  if (job.taskId) console.log(`Task: ${job.taskId}`);
  if (status === 'lost') console.log(lostText(job));
  for (const line of info.log) console.log(`  ${line}`);
  if (status === 'failed' || status === 'lost') process.exitCode = 1;
  return info;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runJobWait(id: string, options: JobOptions = {}) {
  const dir = dirOf(options);
  const limit = options.timeout === undefined ? Infinity : Number(options.timeout) * 1000;
  if (Number.isNaN(limit)) throw new Error('--timeout must be a number of seconds.');
  const started = Date.now();
  for (;;) {
    const job = readJob(dir, id);
    if (!job) return unknown(id);
    const status = statusOf(job, options);
    if (status !== 'running' && status !== 'queued' || Date.now() - started >= limit) {
      return finishWait(job, status, dir, options);
    }
    await sleep(options.pollMs ?? 1000);
  }
}

function exitFor(status: JobStatus): number {
  if (status === 'passed') return 0;
  return status === 'failed' || status === 'lost' ? 1 : 2;
}

function finishWait(job: JobRecord, status: JobStatus, dir: string, o: JobOptions) {
  const info = describe(job, status, dir);
  if (o.json) console.log(JSON.stringify(info, null, 2));
  else if (status === 'lost') console.log(lostText(job));
  else if (status === 'passed') console.log(`Job ${job.id} passed.`);
  else if (status === 'failed') console.log(`Job ${job.id} failed (exit ${job.exitCode}).`);
  else console.log(`Job ${job.id} is still ${status}; it keeps running.`);
  process.exitCode = exitFor(status);
  return info;
}

export function runJobList(options: JobOptions = {}) {
  const dir = dirOf(options);
  const jobs = listJobs(dir).reverse();
  const rows = jobs.map((j) => describe(j, statusOf(j, options), dir));
  if (options.json) {
    console.log(JSON.stringify(rows, null, 2));
    return rows;
  }
  if (rows.length === 0) console.log('No jobs yet.');
  for (const r of rows) console.log(`${r.id}  ${r.status}  ${r.commit.slice(0, 8)}  ${r.command}`);
  return rows;
}
