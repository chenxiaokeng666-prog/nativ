import fs from 'node:fs';
import { resolveProjectRoot, resolveState, worktreeDirFor } from '../modules/state/index.js';

export const WORKER_RULES = [
  'When worktree is set, work only inside it: every file you read or write and every '
    + "command's working directory sits under that folder.",
  'Change only the task targetFiles.',
  'Do not run the verificationCommand yourself; `nativ task complete` runs it.',
  'Never edit .ai/ or read .env files; escalate a contract gap instead.',
  'You have three attempts to pass verification, then block the task.',
];

export interface WorkerBrief {
  worktree: string | null;
  rules: string[];
}

/** The task's worktree folder, if it exists, plus the standing rules. */
export async function workerBrief(root: string, taskId: string): Promise<WorkerBrief> {
  // The folder is the truth: branch names carry the id twice for ids like task-64.
  const dir = worktreeDirFor(resolveState(resolveProjectRoot(root)), taskId);
  return { worktree: fs.existsSync(dir) ? dir : null, rules: WORKER_RULES };
}
