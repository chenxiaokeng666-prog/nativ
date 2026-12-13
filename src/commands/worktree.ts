import {
  worktreeCreate, worktreeList, worktreeMerge, worktreeRemove, type WorktreeOutcome,
} from '../modules/execution/index.js';

export type {
  WorktreeCreateOptions, WorktreeCreateResult, WorktreeInfo, WorktreeMergeOptions, WorktreeMergeResult,
  WorktreeRemoveOptions,
} from '../modules/execution/index.js';

// Prints what an action returned, then hands back its result.
function show<T>(outcome: WorktreeOutcome<T>): T {
  outcome.lines.forEach((l) => (l.err ? console.error(l.text) : console.log(l.text)));
  if (outcome.failed) process.exitCode = 1;
  return outcome.result;
}

export async function runWorktreeCreate(...a: Parameters<typeof worktreeCreate>) {
  return show(await worktreeCreate(...a));
}

export async function runWorktreeList(...a: Parameters<typeof worktreeList>) {
  return show(await worktreeList(...a));
}

export async function runWorktreeMerge(...a: Parameters<typeof worktreeMerge>) {
  return show(await worktreeMerge(...a));
}

export async function runWorktreeRemove(...a: Parameters<typeof worktreeRemove>) {
  return show(await worktreeRemove(...a));
}
