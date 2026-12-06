import fs from 'node:fs';
import path from 'node:path';
import { statePath, resolveState } from '../modules/state/index.js';
import { spawnSync } from 'node:child_process';
import { loadPlan } from '../core/lock-manager.js';
import { linkWorktreeAiDirectory, linkWorktreeNodeModules } from '../core/root-resolver.js';
import type { QueueState } from './orchestrator.js';

export interface MilestoneBranch {
  branch: string;
  worktreeDir: string;
  /** The ref the branch was created from, or null when it already existed. */
  createdFrom: string | null;
}

function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return { ok: res.status === 0, out: `${res.stdout ?? ''}${res.stderr ?? ''}`.trim() };
}

function branchPrefix(root: string): string {
  const file = statePath(resolveState(root), 'config');
  if (!fs.existsSync(file)) return 'nativ/';
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  return config?.queue?.branchPrefix ?? 'nativ/';
}

function branchExists(root: string, branch: string): boolean {
  return git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).ok;
}

function previousMilestoneId(root: string, milestoneId: string): string | null {
  const plan = loadPlan(statePath(resolveState(root), 'plan'), { silent: true });
  const ids = (plan?.milestones ?? []).map((m: { id: string }) => m.id);
  const index = ids.indexOf(milestoneId);
  return index > 0 ? ids[index - 1] : null;
}

/** The unmerged previous milestone branch when there is one, else the base branch. */
function startPoint(root: string, state: QueueState, milestoneId: string, prefix: string): string {
  const base = state.baseBranch ?? 'main';
  const previous = previousMilestoneId(root, milestoneId);
  if (!previous) return base;
  const prevBranch = state.branches?.[previous] ?? `${prefix}${previous}`;
  if (!branchExists(root, prevBranch)) return base;
  const merged = git(root, ['merge-base', '--is-ancestor', prevBranch, base]).ok;
  return merged ? base : prevBranch;
}

/** A removed worktree can leave links or an empty folder behind; git then refuses to add. */
function clearLeftoverDir(dir: string): void {
  if (!fs.existsSync(dir)) return;
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}

function ensureWorktree(root: string, worktreeDir: string, branch: string): void {
  git(root, ['worktree', 'prune']);
  if (!fs.existsSync(path.join(worktreeDir, '.git'))) {
    fs.mkdirSync(path.dirname(worktreeDir), { recursive: true });
    clearLeftoverDir(worktreeDir);
    const added = git(root, ['worktree', 'add', worktreeDir, branch]);
    if (!added.ok) throw new Error(`Milestone worktree failed: ${added.out}`);
  }
  linkWorktreeAiDirectory(worktreeDir, root);
  linkWorktreeNodeModules(worktreeDir, root);
}

/**
 * Creates or reuses `<prefix><milestoneId>` and its worktree. The owner's checkout is never
 * switched; the branch is recorded in `state.branches` for the caller to save.
 */
export function ensureMilestoneBranch(
  root: string,
  state: QueueState,
  milestoneId: string,
): MilestoneBranch {
  const prefix = branchPrefix(root);
  const branch = `${prefix}${milestoneId}`;
  let createdFrom: string | null = null;
  if (!branchExists(root, branch)) {
    createdFrom = startPoint(root, state, milestoneId, prefix);
    const made = git(root, ['branch', branch, createdFrom]);
    if (!made.ok) throw new Error(`Milestone branch ${branch} failed: ${made.out}`);
  }
  const worktreeDir = path.join(root, '.worktrees', `milestone-${milestoneId}`);
  ensureWorktree(root, worktreeDir, branch);
  state.branches = { ...state.branches, [milestoneId]: branch };
  return { branch, worktreeDir, createdFrom };
}
