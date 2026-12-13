// One machine-wide lock for full-suite jobs, kept in the nativ home so every project shares it.
import fs from 'node:fs';
import path from 'node:path';
import { resolveStateHome } from '../../modules/state/index.js';
import { effectiveStatus, listJobs } from './job-store.js';

export interface TurnOptions {
  home?: string;
  jobsDir: string;
  pollMs?: number;
  timeoutMs?: number;
  isAlive?: (pid: number) => boolean;
}

interface LockOwner {
  pid: number;
  jobId: string;
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export const jobLockPath = (home = resolveStateHome()): string => path.join(home, 'check.lock');

function readOwner(file: string): LockOwner | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as LockOwner;
  } catch {
    return null;
  }
}

// True when no earlier queued job (by createdAt) is still waiting.
function isFirstInLine(jobId: string, opts: TurnOptions, isAlive: (p: number) => boolean): boolean {
  const waiting = listJobs(opts.jobsDir)
    .filter((j) => effectiveStatus(j, Date.now(), isAlive) === 'queued');
  const head = waiting[0];
  return !head || head.id === jobId;
}

function tryTake(file: string, owner: LockOwner): boolean {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(owner), { flag: 'wx' });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw err;
  }
}

// Waits first come, first served; takes over a lock whose owner process is dead.
export async function acquireTurn(jobId: string, opts: TurnOptions): Promise<() => void> {
  const file = jobLockPath(opts.home);
  const isAlive = opts.isAlive ?? pidAlive;
  const deadline = Date.now() + (opts.timeoutMs ?? 30 * 60_000);
  for (;;) {
    const owner = readOwner(file);
    if (owner && !isAlive(owner.pid)) fs.rmSync(file, { force: true });
    const free = !fs.existsSync(file);
    if (free && isFirstInLine(jobId, opts, isAlive) && tryTake(file, { pid: process.pid, jobId })) {
      return () => releaseTurn(file, jobId);
    }
    if (Date.now() > deadline) throw new Error(`Timed out waiting for the check lock (job ${jobId}).`);
    await new Promise((resolve) => setTimeout(resolve, opts.pollMs ?? 200));
  }
}

function releaseTurn(file: string, jobId: string): void {
  const owner = readOwner(file);
  if (owner?.jobId === jobId) fs.rmSync(file, { force: true });
}

