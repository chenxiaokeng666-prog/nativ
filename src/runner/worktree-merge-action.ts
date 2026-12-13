import path from 'node:path';
import pc from 'picocolors';
import type { MasterPlanTask } from '../modules/state/index.js';
import { resolveProjectRoot, resolveState, worktreeDirFor } from '../modules/state/index.js';
import { CircuitBreaker } from '../modules/contracts/index.js';
import { mergeAgentWorktree, WorktreeMergeError } from '../core/worktree-merge.js';
import { Out, isGitRepo, loadPlan, type WorktreeOutcome } from './worktree-actions.js';

export interface WorktreeMergeOptions {
  force?: boolean;
  json?: boolean;
}

export interface WorktreeMergeResult {
  success: boolean;
  taskId: string;
  branch: string;
  merged: boolean;
  /** Uncommitted agent work was committed on the agent branch before merging. */
  committedPendingWork?: boolean;
  message: string;
}

export async function worktreeMerge(
  taskId: string,
  targetDirArg?: string,
  options: WorktreeMergeOptions = {}
): Promise<WorktreeOutcome<WorktreeMergeResult | null>> {
  const o = new Out();
  const rootDir = resolveProjectRoot(targetDirArg);

  if (!isGitRepo(rootDir)) {
    const msg = `Not a git repository: ${rootDir}`;
    if (options.json) {
      o.log(JSON.stringify({ success: false, error: msg }, null, 2));
    } else {
      o.err(pc.red(`\n✖ ${msg}\n`));
    }
    o.failed = true;
    return o.done(null);
  }

  // ─── Safe Merge Gatekeeper ─────────────────────────────────────────────────
  if (!options.force) {
    // Check 1: Verify task status in master_plan.json
    const plan = loadPlan(rootDir);
    if (plan) {
      let foundTask: MasterPlanTask | null = null;
      for (const m of plan.milestones) {
        const t = m.tasks.find((task) => task.id === taskId);
        if (t) {
          foundTask = t;
          break;
        }
      }

      if (foundTask && foundTask.status !== 'completed') {
        const msg = `[GATEKEEPER REJECTED] Task '${taskId}' has status '${foundTask.status}'. `
          + "Only tasks verified and marked 'completed' may be merged. (Use --force to override)";
        if (options.json) {
          o.log(JSON.stringify({ success: false, error: msg, status: foundTask.status }, null, 2));
        } else {
          o.err(pc.red(`\n✖ ${msg}`));
          o.log(pc.yellow(`Complete task verification first with:\n  nativ task complete ${taskId}\n`));
        }
        o.failed = true;
        return o.done(null);
      }
    }

    // Check 2: Verify Governor Circuit Breaker is not tripped
    const breaker = CircuitBreaker.getStatus(rootDir, taskId);
    if (breaker.tripped) {
      const msg = `[GATEKEEPER REJECTED] Task '${taskId}' has a tripped Circuit Breaker in the Contract Governor. `
        + 'Active escalation must be resolved before merging.';
      if (options.json) {
        o.log(JSON.stringify({ success: false, error: msg, circuitBreaker: breaker }, null, 2));
      } else {
        o.err(pc.red(`\n✖ ${msg}\n`));
      }
      o.failed = true;
      return o.done(null);
    }
  } else if (!options.json) {
    o.log(pc.yellow(`⚠ Safe Merge Gatekeeper bypassed via --force.`));
  }

  const worktreeDir = worktreeDirFor(resolveState(rootDir), taskId);
  const branchName = `agent/task-${taskId}`;

  try {
    if (!options.json) {
      o.log(pc.cyan(`\n🔀 Merging worktree for Task [${taskId}]...`));
    }

    // Commits any uncommitted agent work, merges, and only then removes the worktree and branch.
    const outcome = mergeAgentWorktree(rootDir, taskId);
    if (!options.json) {
      if (outcome.committedPendingWork) {
        const short = outcome.pendingCommit?.slice(0, 7);
        o.log(pc.yellow(`  ✔ Committed uncommitted agent work on ${branchName} before merging (${short})`));
      }
      o.log(pc.green(`  ✔ Merged branch ${pc.bold(branchName)} into current branch`));
      o.log(outcome.cleanedUp
        ? pc.dim(`  ✔ Removed ${worktreeDir} and branch ${branchName}`)
        : pc.yellow(`  ⚠ ${outcome.message}`));
    }

    const result: WorktreeMergeResult = {
      success: true,
      taskId,
      branch: branchName,
      merged: true,
      committedPendingWork: outcome.committedPendingWork,
      message: outcome.cleanedUp ? `Task [${taskId}] worktree cleanly merged` : outcome.message,
    };

    if (options.json) {
      o.log(JSON.stringify(result, null, 2));
    } else {
      o.log(pc.bold(pc.green(`\n✔ Task [${taskId}] worktree cleanly merged!\n`)));
    }

    return o.done(result);
  } catch (err: any) {
    const msg = `Failed to merge worktree: ${err.message}`;
    const workPreserved = err instanceof WorktreeMergeError ? err.workPreserved : undefined;
    if (options.json) {
      const failure = { success: false, error: msg, ...(workPreserved !== undefined ? { workPreserved } : {}) };
      o.log(JSON.stringify(failure, null, 2));
    } else {
      o.err(pc.red(`\n✖ ${msg}\n`));
    }
    o.failed = true;
    return o.done(null);
  }
}
