// Runs the archive regression suite as a reusable background job and waits for its result.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { digestOutput } from './verifier/output-digest.js';
import { resolveGitHead } from './git-head.js';
import { resolveState, statePath } from '../modules/state/index.js';
import { submitJob } from './jobs/job-submit.js';
import { startDetached } from './jobs/job-detach.js';
import { pidAlive } from './jobs/job-lock.js';
import { readJob, effectiveStatus, jobLogPath, treeFingerprint } from './jobs/job-store.js';
import type { VerifyTimeout } from './verify-timeout.js';
import { ArchiveRefusal, type ArchiveDeps } from './milestone-archive.js';

const CLI_ENTRY = fileURLToPath(new URL('../../bin/cli.js', import.meta.url));
const WAIT_SLACK_MS = 120_000;

/** Same commit, same whole-tree change and same command reuse a passed job. */
function submitSuite(command: string, dir: string, jobsDir: string, ms: number, deps: ArchiveDeps) {
  const commit = resolveGitHead(dir);
  // Without git nothing proves the tree is unchanged, so every run is new.
  const fingerprint = commit ? treeFingerprint(dir) : `no-git-${Date.now()}`;
  return submitJob({
    root: dir, taskId: null, command, jobsDir, timeoutMs: ms,
    commit: commit ?? 'no-git', fingerprint, isAlive: deps.isAlive,
  });
}

async function waitJob(jobsDir: string, id: string, deadline: number, deps: ArchiveDeps) {
  const isAlive = deps.isAlive ?? pidAlive;
  for (;;) {
    const status = effectiveStatus(readJob(jobsDir, id)!, Date.now(), isAlive);
    if (status === 'passed' || status === 'failed' || status === 'lost') return status;
    if (Date.now() >= deadline) return 'pending';
    await new Promise((r) => setTimeout(r, deps.pollMs ?? 1000));
  }
}

/** Runs the suite as a background job; true when it was killed for running past its limit. */
export async function runSuite(
  command: string, dir: string, targetDir: string, limit: VerifyTimeout, deps: ArchiveDeps,
): Promise<boolean> {
  const jobsDir = statePath(resolveState(targetDir), 'jobsDir');
  const submitted = submitSuite(command, dir, jobsDir, limit.ms, deps);
  const id = submitted.job.id;
  const report = deps.onJob ?? ((jid: string) => process.stderr.write(`Test suite job: ${jid}\n`));
  report(id);
  const start = deps.start ?? ((j, d) => void startDetached(j, { entry: CLI_ENTRY, jobsDir: d, cwd: targetDir }));
  if (!submitted.joined && !submitted.reused) await start(submitted.job, jobsDir);
  const deadline = Date.now() + (deps.waitMs ?? limit.ms + WAIT_SLACK_MS);
  const status = await waitJob(jobsDir, id, deadline, deps);
  if (status === 'pending') {
    throw new ArchiveRefusal(
      `The test suite is still running as job ${id}. Nothing was archived. `
      + `Run \`nativ job wait ${id}\`, then archive again.`,
    );
  }
  if (status === 'lost') {
    throw new ArchiveRefusal(`The test suite job ${id} stopped without a result. Run the command again.`);
  }
  if (status === 'passed') return false;
  const logFile = jobLogPath(jobsDir, id);
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  if (log.includes('[timeout]')) return true;
  const exit = readJob(jobsDir, id)!.exitCode;
  throw new ArchiveRefusal(`The test suite failed: exit code ${exit}\n${digestOutput(log.trim(), 15)}`);
}
