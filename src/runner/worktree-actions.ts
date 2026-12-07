import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import type { MasterPlan } from '../modules/state/index.js';
import {
  resolveProjectRoot,
  linkWorktreeAiDirectory,
  safeUnlinkWorktreeAiDirectory,
  linkWorktreeNodeModules,
  safeUnlinkWorktreeNodeModules,
} from '../modules/state/index.js';
import { planStore } from '../modules/plan/index.js';

export function isGitRepo(targetDir: string): boolean {
  try {
    execSync('git rev-parse --is-inside-work-tree', { cwd: targetDir, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function loadPlan(rootDir: string): MasterPlan | null {
  return planStore.readPlan(rootDir);
}

/** One output line; err lines belong on stderr. */
export interface OutLine { text: string; err?: boolean }

/** What an action returns: its result, the lines it would print and whether it failed. */
export interface WorktreeOutcome<T> { result: T; lines: OutLine[]; failed: boolean }

export class Out {
  lines: OutLine[] = [];
  failed = false;
  log(text = ''): void { this.lines.push({ text }); }
  err(text = ''): void { this.lines.push({ text, err: true }); }
  done<T>(result: T): WorktreeOutcome<T> { return { result, lines: this.lines, failed: this.failed }; }
}

/** Runs git; in text mode its own output becomes lines, as the terminal showed it before. */
export function runGit(o: Out, cmd: string, cwd: string, json?: boolean): void {
  if (json) {
    execSync(cmd, { cwd, stdio: 'pipe' });
    return;
  }
  const res = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8' });
  const trim = (t: string) => t.replace(/\n$/, '');
  if (res.stdout) o.log(trim(res.stdout));
  if (res.stderr) o.err(trim(res.stderr));
  if (res.status !== 0) throw new Error(`Command failed: ${cmd}`);
}

export interface WorktreeRemoveResult {
  success: boolean;
  taskId: string;
  branch: string;
  removed: boolean;
  message: string;
}

export interface WorktreeCreateOptions {
  json?: boolean;
}

export interface WorktreeCreateResult {
  success: boolean;
  taskId: string;
  branch: string;
  worktreeDir: string;
  aiMounted: boolean;
  message: string;
}

export async function worktreeCreate(
  taskId: string,
  targetDirArg?: string,
  options: WorktreeCreateOptions = {}
): Promise<WorktreeOutcome<WorktreeCreateResult | null>> {
  const o = new Out();
  const rootDir = resolveProjectRoot(targetDirArg);

  if (!isGitRepo(rootDir)) {
    const msg = `Not a git repository: ${rootDir}`;
    if (options.json) {
      o.log(JSON.stringify({ success: false, error: msg }, null, 2));
    } else {
      o.err(pc.red(`\n✖ ${msg}`));
      o.log(pc.yellow('Git must be initialized to use worktree features.\n'));
    }
    o.failed = true;
    return o.done(null);
  }

  const plan = loadPlan(rootDir);
  if (plan) {
    let taskExists = false;
    for (const m of plan.milestones) {
      if (m.tasks.some((t) => t.id === taskId)) {
        taskExists = true;
        break;
      }
    }
    if (!taskExists && !options.json) {
      o.log(pc.yellow(`⚠ Warning: Task [${taskId}] is not declared in .ai/master_plan.json.`));
    }
  }

  const worktreeDir = path.join(rootDir, '.worktrees', `task-${taskId}`);
  const branchName = `agent/task-${taskId}`;

  if (fs.existsSync(path.join(worktreeDir, '.git'))) {
    // A real worktree: make sure its mounts survived (they are the first thing a manual cleanup removes).
    const aiMounted = linkWorktreeAiDirectory(worktreeDir, rootDir);
    linkWorktreeNodeModules(worktreeDir, rootDir);
    const msg = `Worktree already exists at: ${worktreeDir}`;
    if (options.json) {
      const info = {
        success: true, taskId, branch: branchName, worktreeDir, alreadyExists: true, aiMounted, message: msg,
      };
      o.log(JSON.stringify(info, null, 2));
    } else {
      o.log(pc.yellow(`\n⚠ ${msg}\n`));
    }
    return o.done({ success: true, taskId, branch: branchName, worktreeDir, aiMounted, message: msg });
  }

  if (fs.existsSync(worktreeDir)) {
    // Left behind by a manual or interrupted cleanup: git no longer knows it. An empty shell is safe
    // to clear; anything with files in it may be someone's work, so stop instead of deleting it.
    safeUnlinkWorktreeNodeModules(worktreeDir);
    safeUnlinkWorktreeAiDirectory(worktreeDir);
    if (fs.readdirSync(worktreeDir).length > 0) {
      const msg = `${worktreeDir} exists but is not a git worktree and still contains files. `
        + 'Move or delete it, then retry.';
      if (options.json) {
        o.log(JSON.stringify({ success: false, error: msg }, null, 2));
      } else {
        o.err(pc.red(`\n✖ ${msg}\n`));
      }
      o.failed = true;
      return o.done(null);
    }
    fs.rmdirSync(worktreeDir);
  }

  try {
    if (!options.json) {
      o.log(pc.cyan(`\n🌿 Spawning isolated Git Worktree for Task [${taskId}]...`));
    }

    fs.mkdirSync(path.join(rootDir, '.worktrees'), { recursive: true });

    // Prune stale git worktrees so git worktree add does not fail on orphaned records
    try {
      execSync('git worktree prune', { cwd: rootDir, stdio: 'ignore' });
    } catch {}

    // The agent branch outlives a manually deleted worktree folder; reuse it (keeping its commits)
    // instead of failing on "a branch named ... already exists".
    let branchExists = true;
    try {
      execSync(`git rev-parse --verify --quiet "refs/heads/${branchName}"`, { cwd: rootDir, stdio: 'ignore' });
    } catch {
      branchExists = false;
    }
    const add = branchExists
      ? `git worktree add "${worktreeDir}" "${branchName}"`
      : `git worktree add "${worktreeDir}" -b "${branchName}"`;
    runGit(o, add, rootDir, options.json);
    if (branchExists && !options.json) {
      o.log(pc.dim(`  Reused existing branch ${branchName} (its earlier commits are kept).`));
    }

    // Link/mount .ai contract directory into the worktree
    const aiMounted = linkWorktreeAiDirectory(worktreeDir, rootDir);
    linkWorktreeNodeModules(worktreeDir, rootDir);

    const result: WorktreeCreateResult = {
      success: true,
      taskId,
      branch: branchName,
      worktreeDir,
      aiMounted,
      message: `Worktree for ${taskId} created successfully`,
    };

    if (options.json) {
      o.log(JSON.stringify(result, null, 2));
    } else {
      o.log(pc.bold(pc.green(`\n✔ Worktree created successfully!`)));
      o.log(pc.dim('  Branch:     ') + pc.cyan(branchName));
      o.log(pc.dim('  Location:   ') + pc.white(worktreeDir));
      const mount = aiMounted ? pc.green('Linked to project root') : pc.dim('Resolved dynamically');
      o.log(pc.dim('  .ai Mount:  ') + mount);
      o.log(pc.dim('\nExecution Instructions:'));
      o.log(pc.white(`  Run your agent in: ${worktreeDir}`));
      o.log(pc.dim(`  When completed and verified, merge with: `) + pc.cyan(`nativ worktree merge ${taskId}\n`));
    }

    return o.done(result);
  } catch (err: any) {
    const msg = `Failed to create git worktree: ${err.message}`;
    if (options.json) {
      o.log(JSON.stringify({ success: false, error: msg }, null, 2));
    } else {
      o.err(pc.red(`\n✖ ${msg}\n`));
    }
    o.failed = true;
    return o.done(null);
  }
}

export interface WorktreeInfo {
  path: string;
  head: string;
  branch: string;
  isAgentWorktree: boolean;
  taskId?: string;
}

export async function worktreeList(
  targetDirArg?: string,
  options: { json?: boolean } = {},
): Promise<WorktreeOutcome<WorktreeInfo[]>> {
  const o = new Out();
  const rootDir = resolveProjectRoot(targetDirArg);

  if (!isGitRepo(rootDir)) {
    if (options.json) {
      o.log(JSON.stringify({ success: false, error: 'Not a git repository' }, null, 2));
    } else {
      o.err(pc.red(`\n✖ Not a git repository: ${rootDir}\n`));
    }
    o.failed = true;
    return o.done([]);
  }

  try {
    const raw = execSync('git worktree list --porcelain', { cwd: rootDir, encoding: 'utf8' });
    const worktrees: WorktreeInfo[] = [];

    const blocks = raw.trim().split('\n\n');
    for (const block of blocks) {
      const lines = block.split('\n');
      let wtPath = '';
      let head = '';
      let branch = '';

      for (const line of lines) {
        if (line.startsWith('worktree ')) wtPath = line.substring(9).trim();
        else if (line.startsWith('HEAD ')) head = line.substring(5).trim();
        else if (line.startsWith('branch ')) branch = line.substring(7).trim().replace('refs/heads/', '');
      }

      if (wtPath) {
        const isAgent = wtPath.includes('.worktrees') || branch.startsWith('agent/task-');
        const match = branch.match(/^agent\/task-(.+)$/);
        worktrees.push({
          path: wtPath,
          head,
          branch: branch || 'detached',
          isAgentWorktree: isAgent,
          taskId: match ? match[1] : undefined,
        });
      }
    }

    if (options.json) {
      o.log(JSON.stringify(worktrees, null, 2));
      return o.done(worktrees);
    }

    o.log(pc.bold(pc.cyan('\n🌿 Active Git Worktrees:')));
    worktrees.forEach((wt, index) => {
      if (wt.isAgentWorktree) {
        o.log(pc.green(`  ▶ [${wt.taskId || 'agent'}] `) + pc.white(wt.branch) + pc.dim(` (${wt.path})`));
      } else {
        // git always lists the main worktree first; any other non-agent entry was added outside nativ.
        o.log(pc.dim(`  • [${index === 0 ? 'main' : 'linked'}] `) + pc.white(wt.branch) + pc.dim(` (${wt.path})`));
      }
    });
    o.log();
    return o.done(worktrees);
  } catch (err: any) {
    if (options.json) {
      o.log(JSON.stringify({ success: false, error: err.message }, null, 2));
    } else {
      o.err(pc.red(`\n✖ Failed to list worktrees: ${err.message}\n`));
    }
    o.failed = true;
    return o.done([]);
  }
}

export interface WorktreeRemoveOptions {
  force?: boolean;
  json?: boolean;
}

export async function worktreeRemove(
  taskId: string,
  targetDirArg?: string,
  options: WorktreeRemoveOptions = {}
): Promise<WorktreeOutcome<WorktreeRemoveResult | null>> {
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

  const worktreeDir = path.join(rootDir, '.worktrees', `task-${taskId}`);
  const branchName = `agent/task-${taskId}`;

  try {
    if (!options.json) {
      o.log(pc.yellow(`\n🗑 Cleaning up worktree for Task [${taskId}] without merging...`));
    }

    if (fs.existsSync(worktreeDir)) {
      safeUnlinkWorktreeNodeModules(worktreeDir);
      safeUnlinkWorktreeAiDirectory(worktreeDir);
      try {
        runGit(o, `git worktree remove "${worktreeDir}" --force`, rootDir, options.json);
      } catch {}
      try {
        execSync('git worktree prune', { cwd: rootDir, stdio: 'ignore' });
      } catch {}
      if (fs.existsSync(worktreeDir)) {
        try {
          fs.rmSync(worktreeDir, { recursive: true, force: true });
        } catch {}
      }
      if (!options.json) {
        o.log(pc.dim(`  ✔ Removed worktree directory: ${worktreeDir}`));
      }
    }

    // Delete branch
    try {
      execSync(`git branch -D "${branchName}"`, { cwd: rootDir, stdio: 'ignore' });
      if (!options.json) {
        o.log(pc.dim(`  ✔ Discarded branch ${branchName}`));
      }
    } catch {
      // Ignore if branch doesn't exist
    }

    const result = {
      success: true,
      taskId,
      branch: branchName,
      removed: true,
      message: `Worktree for Task [${taskId}] removed`,
    };

    if (options.json) {
      o.log(JSON.stringify(result, null, 2));
    } else {
      o.log(pc.green(`\n✔ Worktree for Task [${taskId}] successfully removed.\n`));
    }
    return o.done(result);
  } catch (err: any) {
    const msg = `Failed to remove worktree: ${err.message}`;
    if (options.json) {
      o.log(JSON.stringify({ success: false, error: msg }, null, 2));
    } else {
      o.err(pc.red(`\n✖ ${msg}\n`));
    }
    o.failed = true;
    return o.done(null);
  }
}
