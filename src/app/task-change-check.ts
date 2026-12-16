// Refuses completion when none of the task's target files changed.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MasterPlanTask } from '../modules/state/index.js';
import { taskChanges, GitChangesError } from '../modules/insights/index.js';
import { refused, withoutBookkeeping } from './task-shared.js';
import type { Refused } from './task-shared.js';

const run = promisify(execFile);
const slash = (p: string) => p.replace(/\\/g, '/');

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', args, { cwd, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  return stdout;
}

async function isGitRepo(dir: string): Promise<boolean> {
  try {
    return (await git(dir, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true';
  } catch {
    return false;
  }
}

/** A target is a file, a folder or a glob; a glob counts by the folder before its first star. */
function matches(file: string, target: string): boolean {
  const t = slash(target).replace(/\/+$/, '');
  const star = t.indexOf('*');
  if (star >= 0) return file.startsWith(t.slice(0, star));
  return file === t || file.startsWith(`${t}/`);
}

/** Changed paths against the recorded start commit, or against HEAD when none was recorded. */
async function changedPaths(root: string, taskId: string, workDir: string): Promise<string[]> {
  try {
    return (await taskChanges(root, taskId)).files.map((f) => f.path);
  } catch (err) {
    if (!(err instanceof GitChangesError) || err.code !== 'NO_BASELINE') throw err;
  }
  const tracked = await git(workDir, ['diff', '--name-only', '-z', 'HEAD', '--']);
  const others = await git(workDir, ['ls-files', '--others', '--exclude-standard', '-z']);
  return `${tracked}\0${others}`.split('\0').filter(Boolean).map(slash);
}

/** Content hash of a file, or 'deleted' when it is gone. */
function hashFile(workDir: string, file: string): string {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(path.join(workDir, file))).digest('hex');
  } catch {
    return 'deleted';
  }
}

/** Hashes every file that already differs from HEAD (dirty or untracked), minus nativ bookkeeping. */
export async function snapshotDirtyFiles(root: string, workDir: string): Promise<Record<string, string>> {
  if (!(await isGitRepo(workDir))) return {};
  const tracked = await git(workDir, ['diff', '--name-only', '-z', 'HEAD', '--']);
  const others = await git(workDir, ['ls-files', '--others', '--exclude-standard', '-z']);
  const names = `${tracked}\0${others}`.split('\0').filter(Boolean).map(slash);
  const files: Record<string, string> = {};
  for (const file of withoutBookkeeping(root, names)) files[file] = hashFile(workDir, file);
  return files;
}

export async function checkTaskChange(
  root: string, task: MasterPlanTask, workDir: string,
): Promise<Refused | null> {
  const targets = task.targetFiles ?? [];
  if (targets.length === 0) return null;
  if (!(await isGitRepo(workDir))) return null;
  const changed = await changedPaths(root, task.id, workDir);
  if (changed.some((file) => targets.some((t) => matches(file, t)))) return null;
  const reason = `Task [${task.id}] changed none of its target files (${targets.join(', ')}). ` +
    'Make the change in those files, then complete again.';
  return refused('no_change', reason);
}
