import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { ledgerBaseline, loadLedger } from '../task-ledger.js';
import { resolveState, worktreeDirFor } from '../../modules/state/index.js';

const DIFF_LIMIT = 1024 * 1024;

export type ChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked';

export interface ChangedFile {
  path: string;
  added: number;
  removed: number;
  status: ChangeStatus;
}

export interface TaskChanges {
  scope: 'worktree' | 'main';
  base: string | null;
  files: ChangedFile[];
  diff?: string;
  diffTruncated?: boolean;
}

export class GitChangesError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'GitChangesError';
  }
}

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, timeout: 10_000, maxBuffer: 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err) reject(new GitChangesError('GIT_ERROR', `git ${args[0]} failed: ${err.message}`));
        else resolve(stdout);
      });
  });
}

/** Streams a diff and keeps at most DIFF_LIMIT bytes, cut at a line end. */
function gitDiff(cwd: string, args: string[]): Promise<{ text: string; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    let total = 0;
    let truncated = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      if (truncated) return;
      timedOut = true;
      child.kill();
    }, 10_000);
    child.stdout.on('data', (chunk: Buffer) => {
      if (truncated) return;
      chunks.push(chunk);
      total += chunk.length;
      if (total > DIFF_LIMIT) {
        truncated = true;
        child.kill();
      }
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new GitChangesError('GIT_ERROR', `git ${args[0]} failed: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new GitChangesError('GIT_ERROR', 'git diff timed out after 10 s'));
      if (!truncated && code !== 0) {
        return reject(new GitChangesError('GIT_ERROR', `git diff failed with exit code ${code}`));
      }
      resolve(cutAtLineEnd(Buffer.concat(chunks), truncated));
    });
  });
}

function cutAtLineEnd(buf: Buffer, truncated: boolean) {
  if (!truncated) return { text: buf.toString('utf8'), truncated: false };
  const head = buf.subarray(0, DIFF_LIMIT);
  const end = head.lastIndexOf(10);
  const kept = end === -1 ? head.subarray(0, 0) : head.subarray(0, end + 1);
  return { text: kept.toString('utf8'), truncated: true };
}

const slash = (p: string) => p.replace(/\\/g, '/');

function parseNumstat(out: string): Map<string, { added: number; removed: number }> {
  const map = new Map<string, { added: number; removed: number }>();
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t(.*)$/.exec(parts[i]);
    if (!m) continue;
    let file = m[3];
    if (file === '') { file = parts[i + 2] ?? ''; i += 2; }
    map.set(slash(file), { added: m[1] === '-' ? 0 : +m[1], removed: m[2] === '-' ? 0 : +m[2] });
  }
  return map;
}

function parseNameStatus(out: string): Map<string, ChangeStatus> {
  const map = new Map<string, ChangeStatus>();
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const code = parts[i];
    if (!code) continue;
    const kind = code[0];
    if (kind === 'R' || kind === 'C') {
      map.set(slash(parts[i + 2] ?? ''), kind === 'R' ? 'renamed' : 'added');
      i += 2;
      continue;
    }
    const status: ChangeStatus = kind === 'A' ? 'added' : kind === 'D' ? 'deleted' : 'modified';
    map.set(slash(parts[i + 1] ?? ''), status);
    i += 1;
  }
  return map;
}

function countLines(file: string): number {
  let buf: Buffer;
  try {
    buf = fs.readFileSync(file);
  } catch {
    return 0;
  }
  if (buf.subarray(0, 8000).includes(0)) return 0;
  if (buf.length === 0) return 0;
  let n = 0;
  for (const b of buf) if (b === 10) n++;
  return buf[buf.length - 1] === 10 ? n : n + 1;
}

async function resolveBase(root: string, taskId: string) {
  const wt = worktreeDirFor(resolveState(root), taskId);
  if (fs.existsSync(wt)) {
    const mainHead = (await git(root, ['rev-parse', 'HEAD'])).trim();
    const base = (await git(wt, ['merge-base', 'HEAD', mainHead])).trim();
    return { scope: 'worktree' as const, cwd: wt, base };
  }
  const base = ledgerBaseline(root, taskId);
  if (!base) throw new GitChangesError('NO_BASELINE', `No start commit recorded for ${taskId}`);
  return { scope: 'main' as const, cwd: root, base };
}

/** Content hash of a file, or 'deleted' when it is gone. */
export function hashWorkFile(dir: string, file: string): string {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(path.join(dir, file))).digest('hex');
  } catch {
    return 'deleted';
  }
}

/** Files already dirty at start and untouched since are not this task's change. */
function untouchedSinceStart(root: string, taskId: string, files: ChangedFile[]): Set<string> {
  const snapshot = loadLedger(root)[taskId]?.startSnapshot;
  const untouched = new Set<string>();
  if (!snapshot) return untouched;
  for (const f of files) {
    const atStart = snapshot[f.path];
    if (atStart !== undefined && atStart === hashWorkFile(root, f.path)) untouched.add(f.path);
  }
  return untouched;
}

/**
 * Files still equal to what a gate run left: check output, not the agent's work. Any task's
 * record counts, since one check can leave files while another task is being completed.
 */
export function gateLeftoverFiles(root: string, workDir: string, files: string[]): Set<string> {
  const records = Object.values(loadLedger(root)).map((entry) => entry.gateLeftovers ?? {});
  const pending = Object.values(loadLedger(root)).map((entry) => entry.gatePendingBase);
  const same = files.filter((f) => {
    const hash = hashWorkFile(workDir, f);
    if (records.some((record) => record[f] === hash)) return true;
    return pending.some((base) => base !== undefined && (base[f] ?? 'deleted') !== hash);
  });
  return new Set(same);
}

export async function taskChanges(
  root: string,
  taskId: string,
  opts: { full?: boolean } = {},
): Promise<TaskChanges> {
  const { scope, cwd, base } = await resolveBase(root, taskId);
  const [numstat, names, others] = await Promise.all([
    git(cwd, ['diff', '--numstat', '-z', '-M', base, '--']),
    git(cwd, ['diff', '--name-status', '-z', '-M', base, '--']),
    git(cwd, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const counts = parseNumstat(numstat);
  const files: ChangedFile[] = [];
  for (const [file, status] of parseNameStatus(names)) {
    const c = counts.get(file) ?? { added: 0, removed: 0 };
    files.push({ path: file, added: c.added, removed: c.removed, status });
  }
  for (const raw of others.split('\0').filter(Boolean)) {
    const file = slash(raw);
    files.push({ path: file, added: countLines(path.join(cwd, raw)), removed: 0, status: 'untracked' });
  }
  const skip = scope === 'main' ? untouchedSinceStart(root, taskId, files) : new Set<string>();
  const kept = files.filter((f) => !skip.has(f.path));
  const result: TaskChanges = { scope, base, files: kept };
  if (opts.full) {
    const diff = await gitDiff(cwd, ['diff', base, '--']);
    result.diff = diffWithoutFiles(diff.text, skip);
    if (diff.truncated) result.diffTruncated = true;
  }
  return result;
}

/**
 * Drops the per-file sections of a unified git diff whose path `drop` names. A section whose
 * header cannot be read (quoted names) is kept, so nothing real is ever hidden.
 */
export function diffWithoutFiles(diff: string, drop: ReadonlySet<string>): string {
  if (!drop.size || !diff) return diff;
  return diff.split(/(?=^diff --git )/m).filter((part) => {
    const nl = part.indexOf('\n');
    const m = /^diff --git a\/(.+) b\/(.+)$/.exec(nl === -1 ? part : part.slice(0, nl));
    return !m || !(drop.has(m[2]) || drop.has(m[1]));
  }).join('');
}
