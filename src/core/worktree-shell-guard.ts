/**
 * nativ · Worktree shell guard: a task agent's Bash command must run inside its own worktree.
 * Plain read-only commands and nativ CLI calls may run anywhere.
 */

import fs from 'node:fs';
import path from 'node:path';
import { resolveMainRoot, resolveState, worktreeDirFor } from '../modules/state/index.js';
import { loadOpenTasks, worktreeTaskFromPath, type WriteCheckResult } from './enforcement.js';

const READ_ONLY_PROGRAMS = new Set(['cat', 'ls', 'head', 'tail', 'grep', 'rg', 'wc']);
const READ_ONLY_GIT = new Set(['status', 'diff', 'log', 'show']);
const FIND_WRITE_FLAGS = new Set([
  '-exec', '-execdir', '-ok', '-okdir', '-delete', '-fls', '-fprint', '-fprint0', '-fprintf',
]);

function splitSegments(command: string): string[] {
  return command.split(/&&|\|\||;|\||\n/).map((s) => s.trim()).filter(Boolean);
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

function leadingCd(segment: string): string | null {
  const [program, target, ...rest] = words(segment);
  if (program !== 'cd' || !target || rest.length) return null;
  return target;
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
  const here = worktreeTaskFromPath(cwd, mainRoot);
  const ids = here ? [here] : loadOpenTasks(mainRoot).map((t) => t.id).filter((id) => holdsWorktree(mainRoot, id));
  return { dirs: ids.map((id) => worktreeDirFor(loc, id)), taskIds: ids };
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
  if (!dirs.length) return null;

  const segments = splitSegments(command);
  const cdTarget = segments.length ? leadingCd(segments[0]) : null;
  const workDir = cdTarget ? path.resolve(cwd, cdTarget) : path.resolve(cwd);
  if (dirs.some((dir) => isInside(path.resolve(dir), workDir))) return null;

  const rest = cdTarget ? segments.slice(1) : segments;
  if (rest.every((s) => isNativCall(s) || isReadOnly(s))) return null;

  const cds = dirs.map((dir) => `cd ${dir}`).join(' or ');
  const reason = `nativ role enforcement: this command would run in ${workDir}, outside the ` +
    `worktree of ${taskIds.join(', ')}. Start it with ${cds}.`;
  return { decision: 'deny', mode: 'block', rule: 'worktree_escape', reason, root: mainRoot, relPath: null, taskIds };
}
