import { worktreeList } from './worktree-list.js';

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

/** The task's worktree path, if it has one, plus the standing rules. */
export async function workerBrief(root: string, taskId: string): Promise<WorkerBrief> {
  const { result } = await worktreeList(root, { json: true });
  const match = result.find((w) => w.taskId === taskId);
  return { worktree: match ? match.path : null, rules: WORKER_RULES };
}
