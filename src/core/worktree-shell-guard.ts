/**
 * nativ · Worktree shell guard: a task agent's Bash command must run inside its own worktree.
 * Plain read-only commands and nativ CLI calls may run anywhere.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveMainRoot, resolveState, statePath, worktreeDirFor } from '../modules/state/index.js';
import { loadOpenTasks, parseJsonLoose, worktreeTaskFromPath, type WriteCheckResult } from './enforcement.js';

const READ_ONLY_PROGRAMS = new Set(['cat', 'ls', 'head', 'tail', 'grep', 'rg', 'wc']);
const READ_ONLY_GIT = new Set(['status', 'diff', 'log', 'show']);
const FIND_WRITE_FLAGS = new Set([
  '-exec', '-execdir', '-ok', '-okdir', '-delete', '-fls', '-fprint', '-fprint0', '-fprintf',
]);

function splitSegments(command: string): string[] {
  // A lone & backgrounds a command; >&, &>, <& and 2>&1 are redirections, not separators.
  return command.split(/&&|\|\||;|\||\n|(?<![<>&])&(?![&>])/).map((s) => s.trim()).filter(Boolean);
}

/** Strips leading `(` and `{ ` and trailing `)` from a segment; counts how many groups it opens and closes. */
function stripGrouping(segment: string, depth: number): { text: string; opens: number; closes: number } {
  let text = segment;
  let opens = 0;
  let closes = 0;
  while (/^(\(|\{\s)/.test(text)) {
    if (text.startsWith('(')) opens += 1;
    text = text.slice(1).trim();
  }
  const open = opens + depth;
  while (text.endsWith(')') && closes < open && !text.includes('$(')) {
    closes += 1;
    text = text.slice(0, -1).trim();
  }
  return { text: text.replace(/^\}$/, ''), opens, closes };
}

function words(segment: string): string[] {
  return segment.split(/\s+/).map((w) => w.replace(/^['"]+|['"]+$/g, ''));
}

function isNativCall(segment: string): boolean {
  const [program] = words(segment);
  return program === 'nativ' || /[\\/]nativ(\.cmd|\.exe)?$/.test(program);
}

function isReadOnly(segment: string): boolean {
  if (/[<>`]|\$\(/.test(segment)) return false;
  const [program, sub, ...rest] = words(segment);
  const args = [sub, ...rest];
  if (program === 'rg') return !args.some((w) => w?.startsWith('--pre'));
  if (READ_ONLY_PROGRAMS.has(program)) return true;
  if (program === 'git') return READ_ONLY_GIT.has(sub) && !rest.some((w) => w.startsWith('--output'));
  if (program !== 'find') return false;
  return !args.some((w) => FIND_WRITE_FLAGS.has(w));
}

/** The folder after a cd-like segment: null when unknown (cd -, popd), undefined if not a cd. */
function afterCd(segment: string, workDir: string | null): string | null | undefined {
  const [program, target, ...rest] = words(segment);
  if (program === 'popd') return null;
  if (program !== 'cd' && program !== 'pushd') return undefined;
  if (rest.length) return null;
  if (!target || target === '~') return os.homedir();
  // Flags, variables, backticks, ~user and `-` are not resolved: the folder becomes unknown.
  if (/^-|[$`]/.test(target) || (target.startsWith('~') && !target.startsWith('~/'))) return null;
  if (target.startsWith('~/')) return path.join(os.homedir(), target.slice(2));
  return workDir === null ? null : path.resolve(workDir, target);
}

/** For `git -C <dir> ...`, the dir it runs in and the segment without the -C option. */
function gitDirOption(segment: string): { dir: string; segment: string } | null {
  const [program, flag, dir, ...rest] = words(segment);
  if (program !== 'git' || flag !== '-C' || !dir) return null;
  return { dir, segment: ['git', ...rest].join(' ') };
}

function isInside(dir: string, target: string): boolean {
  const rel = path.relative(dir, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function holdsWorktree(mainRoot: string, taskId: string): boolean {
  if (process.env.NATIV_TASK_ID === taskId && process.env.NATIV_WORKTREE) return true;
  return fs.existsSync(worktreeDirFor(resolveState(mainRoot), taskId));
}

/** The worktrees this agent may run in: its env, the one its cwd is in, else every held one. */
function ownWorktrees(mainRoot: string, cwd: string): { dirs: string[]; taskIds: string[] } {
  const loc = resolveState(mainRoot);
  if (process.env.NATIV_TASK_ID && process.env.NATIV_WORKTREE) {
    return { dirs: [process.env.NATIV_WORKTREE], taskIds: [process.env.NATIV_TASK_ID] };
  }
  const found = worktreeTaskFromPath(cwd, mainRoot);
  // A worktree of a known, not in progress task takes no edits and the agent owns none.
  // An unreadable plan (null status) keeps the cwd worktree, so the agent stays confined.
  const status = found ? taskStatus(mainRoot, found) : null;
  if (found && status !== null && status !== 'in_progress') return { dirs: [], taskIds: [] };
  const here = found;
  const held = loadOpenTasks(mainRoot).map((t) => t.id).filter((id) => holdsWorktree(mainRoot, id));
  const ids = here ? [here] : held;
  return { dirs: ids.map((id) => worktreeDirFor(loc, id)), taskIds: ids };
}

/** The plan status of a task, or null when the plan or the task cannot be read. */
function taskStatus(mainRoot: string, taskId: string): string | null {
  let text: string;
  try {
    text = fs.readFileSync(statePath(resolveState(mainRoot), 'plan'), 'utf8');
  } catch {
    return null;
  }
  const plan = parseJsonLoose<{ milestones?: Array<{ tasks?: Array<{ id?: unknown; status?: unknown }> }> }>(text);
  for (const milestone of plan.milestones ?? []) {
    const task = (milestone.tasks ?? []).find((t) => t.id === taskId);
    if (task && typeof task.status === 'string') return task.status;
  }
  return null;
}

/** The task and status of a folder that is the worktree of a task no longer in progress. */
function closedWorktree(mainRoot: string, dir: string | null): { taskId: string; status: string } | null {
  if (!dir) return null;
  const taskId = worktreeTaskFromPath(dir, mainRoot);
  if (!taskId) return null;
  const status = taskStatus(mainRoot, taskId);
  if (!status || status === 'in_progress') return null;
  return { taskId, status };
}

/** Explains a folder that is the worktree of a task no longer in progress; null for other folders. */
function closedWorktreeReason(mainRoot: string, dir: string | null): string | null {
  const closed = closedWorktree(mainRoot, dir);
  if (!closed) return null;
  return `nativ role enforcement: this command would run in the worktree of ${closed.taskId}, which is ` +
    `${closed.status}. That worktree takes no more edits; a follow-up needs a new or reopened task.`;
}

/** Explains an agent whose cwd is a closed worktree, for a command that runs elsewhere. */
function closedAgentReason(mainRoot: string, cwd: string): string | null {
  const closed = closedWorktree(mainRoot, cwd);
  if (!closed) return null;
  return `nativ role enforcement: this agent works in the worktree of ${closed.taskId}, which is ` +
    `${closed.status}. It takes no more edits there or anywhere else; a follow-up needs a new or ` +
    'reopened task.';
}

/** Denies, in every mode, a task agent's shell command that works outside its worktree. */
export function checkWorktreeShell(
  command: string,
  cwd: string,
  isTaskWriter: boolean,
): WriteCheckResult | null {
  if (!isTaskWriter) return null;
  const mainRoot = resolveMainRoot(cwd);
  const { dirs, taskIds } = ownWorktrees(mainRoot, cwd);
  if (!dirs.length && !closedWorktreeReason(mainRoot, path.resolve(cwd))) return null;

  // Best-effort nudge only: it does not parse python3 -c or bash -c; the gate's main-checkout
  // check (task-68) is the backstop.
  const isOwn = (dir: string) => dirs.some((own) => isInside(path.resolve(own), dir));
  let workDir: string | null = path.resolve(cwd);
  let escaped = false;
  let escapedDir: string | null = null;
  const saved: Array<string | null> = [];
  for (const raw of splitSegments(command)) {
    const group = stripGrouping(raw, saved.length);
    const segment = group.text;
    for (let i = 0; i < group.opens; i += 1) saved.push(workDir);
    const closeGroups = () => {
      for (let i = 0; i < group.closes; i += 1) {
        if (saved.length === 0) continue;
        workDir = saved.pop() ?? null;
      }
    };
    if (!segment) {
      closeGroups();
      continue;
    }
    const next = afterCd(segment, workDir);
    if (next !== undefined) {
      workDir = next;
      closeGroups();
      continue;
    }
    const git = gitDirOption(segment);
    const runDir = git && workDir !== null ? path.resolve(workDir, git.dir) : workDir;
    const effective = git ? git.segment : segment;
    if (isNativCall(effective) || isReadOnly(effective) || (runDir !== null && isOwn(runDir))) {
      closeGroups();
      continue;
    }
    escaped = true;
    escapedDir = runDir;
    break;
  }
  if (!escaped) return null;

  // An agent in a closed worktree owns none, so its reason names only that task.
  const closed = closedWorktreeReason(mainRoot, escapedDir) ??
    (dirs.length ? null : closedAgentReason(mainRoot, path.resolve(cwd)));
  const cds = dirs.map((dir) => `cd ${dir}`).join(' or ');
  const where = escapedDir ?? 'an unknown folder';
  const reason = closed ?? `nativ role enforcement: this command would run in ${where}, outside the ` +
    `worktree of ${taskIds.join(', ')}. Start it with ${cds}.`;
  return { decision: 'deny', mode: 'block', rule: 'worktree_escape', reason, root: mainRoot, relPath: null, taskIds };
}
