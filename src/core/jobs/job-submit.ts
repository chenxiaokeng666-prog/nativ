// Single-flight submit: join a live job, reuse a passed one, or queue a new one.
import path from 'node:path';
import { withFileLockSync } from '../../modules/state/index.js';
import {
  createJob, effectiveStatus, jobKey, listJobs, type JobRecord,
} from './job-store.js';
import { pidAlive } from './job-lock.js';

export interface SubmitInput {
  root: string;
  taskId: string | null;
  command: string;
  commit: string;
  fingerprint: string;
  timeoutMs: number;
  isolation?: 'none' | 'clean';
  jobsDir: string;
  isAlive?: (pid: number) => boolean;
}

export interface SubmitResult {
  job: JobRecord;
  joined: boolean;
  reused: boolean;
}

function findExisting(input: SubmitInput, key: string): SubmitResult | null {
  const isAlive = input.isAlive ?? pidAlive;
  const same = listJobs(input.jobsDir).filter((j) => j.key === key);
  const live = same.find((j) => ['queued', 'running'].includes(effectiveStatus(j, Date.now(), isAlive)));
  if (live) return { job: live, joined: true, reused: false };
  const passed = same.find((j) => j.status === 'passed');
  return passed ? { job: passed, joined: false, reused: true } : null;
}

export function submitJob(input: SubmitInput): SubmitResult {
  const key = jobKey(input.root, input.commit, input.fingerprint, input.command, input.isolation);
  const guard = path.join(input.jobsDir, 'submit');
  return withFileLockSync(guard, () => {
    const existing = findExisting(input, key);
    if (existing) return existing;
    const job = createJob(input.jobsDir, input);
    return { job, joined: false, reused: false };
  });
}
