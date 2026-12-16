// Migration step 4: re-verify, then move the old in-tree folders to the trash and drop the managed
// .gitignore block. Reads the manifest only through migrate.ts, which stays its single writer.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  APPEND_ONLY,
  LEGACY_DIRS,
  STATE_NAMES,
  readProjectId,
  resolveState,
  resolveStateHome,
} from '../modules/state/index.js';
import { AGENT_FILES, listGeneratedPaths, writeExcludeBlock } from '../modules/setup/index.js';
import { findBlockers, migrateRefusal, migrateVerify } from './migrate.js';
import { moveError } from './migrate-errors.js';
import { isAppendOnly } from './migrate-logs.js';
import { readJournal, writeJournal, type Journal } from './migrate-journal.js';

type MoveFn = (paths: string[], id: string, home: string, stamp?: string) => void;

// Moves into the nativ trash; handOff offers the moved folders to the OS trash afterwards.
export type TrashFn = MoveFn & { handOff?: (paths: string[]) => void };

export type RemovePlan =
  | { ok: false; reason: string }
  | { ok: true; projectRoot: string; projectId: string; paths: string[]; checked: number; resume?: boolean };

function systemTrash(file: string): boolean {
  const run = (cmd: string, args: string[]): boolean =>
    spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
  // Windows has no safe system call: it can delete outright, so it uses the trash folder move.
  if (process.platform === 'win32') return false;
  if (process.platform === 'darwin') {
    const script = `tell application "Finder" to delete POSIX file "${file.replace(/"/g, '\\"')}"`;
    return run('osascript', ['-e', script]);
  }
  return run('gio', ['trash', file]) || run('trash-put', [file]);
}

// Rename first; across drives copy and then remove the original, so it is a move, never a loss.
export interface MoveOps {
  rename: (from: string, to: string) => void;
  copy: (from: string, to: string) => void;
}

const realOps: MoveOps = {
  rename: fs.renameSync,
  copy: (from, to) => fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true }),
};

export function moveInto(file: string, dir: string, ops: MoveOps = realOps): void {
  fs.mkdirSync(dir, { recursive: true });
  const to = path.join(dir, path.basename(file));
  try {
    ops.rename(file, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    // A throwing copy leaves the original untouched; it is removed only after the copy exists.
    ops.copy(file, to);
    if (!fs.existsSync(to)) throw new Error(`Copy to ${to} is missing; the original was kept.`);
    fs.rmSync(file, { recursive: true, force: true });
  }
}

const newStamp = (): string => new Date().toISOString().replace(/[:.]/g, '-');

/** Folders always move to <home>/trash/<id>/<timestamp>/; the OS trash gets them later, best effort. */
export function makeTrash(system: (file: string) => boolean, ops: MoveOps = realOps): TrashFn {
  const move: TrashFn = (paths, id, home, when) => {
    const stamp = when ?? newStamp();
    for (const file of paths) moveInto(file, path.join(home, 'trash', id, stamp), ops);
  };
  move.handOff = (paths) => {
    for (const file of paths) {
      try {
        system(file);
      } catch {
        // The folder stays in the nativ trash, which is fine.
      }
    }
  };
  return move;
}

export const defaultTrash: TrashFn = makeTrash(systemTrash);

/** Re-verifies the copy and lists what would be moved. A failed verify changes nothing. */
export function planRemoveOld(startDir?: string, home = resolveStateHome()): RemovePlan {
  const loc = resolveState(startDir, { home });
  const pending = resumePlan(loc.projectRoot, home);
  if (pending) return pending;
  const refusal = migrateRefusal(loc);
  if (refusal) return { ok: false, reason: refusal };
  const blockers = findBlockers(loc);
  if (blockers.length) return { ok: false, reason: `Migration blocked: ${blockers.join('; ')}` };
  const report = migrateVerify(startDir, home);
  if (!report.ok) return { ok: false, reason: `Verify failed: ${report.problems.join('; ')}` };
  const paths = [LEGACY_DIRS.state, LEGACY_DIRS.settings]
    .map((d) => path.join(loc.projectRoot, d))
    .filter((p) => fs.existsSync(p));
  const projectId = readProjectId(loc.projectRoot);
  if (!projectId) return { ok: false, reason: 'No project id; run --copy first.' };
  return { ok: true, projectRoot: loc.projectRoot, projectId, paths, checked: report.checked };
}

// Nativ-owned paths plus any provider file that exists, so none shows up as untracked.
function providerPaths(root: string): string[] {
  const names = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.mcp.json'];
  const agents = AGENT_FILES.map((f) => `.claude/agents/${f}`);
  const present = [...names, ...agents]
    .filter((rel) => fs.existsSync(path.join(root, rel)))
    .map((rel) => `/${rel}`);
  return [...new Set([...listGeneratedPaths(root, 'hidden'), ...present])];
}

// .gitignore is left alone: dropping a committed block would show up as a team-wide diff.
function hideProviderFiles(root: string): void {
  writeExcludeBlock(root, providerPaths(root));
  console.log('Provider files are now hidden through .git/info/exclude.');
  console.log('The nativ block in .gitignore was left as is; remove it in a normal commit');
  console.log('once the whole team has migrated.');
}

// An unfinished journal means a past run stopped midway; it is finished without re-verifying.
function resumePlan(root: string, home: string): RemovePlan | null {
  const projectId = readProjectId(root);
  if (!projectId) return null;
  const journal = readJournal(home, projectId);
  if (journal?.status !== 'moving') return null;
  const paths = journal.entries.filter((e) => e.status === 'pending').map((e) => e.from);
  return { ok: true, projectRoot: root, projectId, paths, checked: 0, resume: true };
}

// Renames each folder to a sibling and back, so a locked folder stops everything before any move.
function preflight(paths: string[], ops: MoveOps): void {
  for (const file of paths) {
    const probe = `${file}.nativ-preflight`;
    try {
      ops.rename(file, probe);
      ops.rename(probe, file);
    } catch (err) {
      throw moveError(err, path.basename(file));
    }
  }
}

type Rename = (from: string, to: string) => void;

function rollback(journal: Journal, rename: Rename): void {
  for (const e of [...journal.entries].reverse()) {
    if (e.status === 'done' && fs.existsSync(e.to)) rename(e.to, e.from);
  }
}

function runMoves(
  journal: Journal,
  trash: TrashFn,
  plan: { projectId: string },
  home: string,
  ops: MoveOps,
  undo: Rename,
): void {
  const save = (): void => writeJournal(home, plan.projectId, journal);
  for (const e of journal.entries) {
    if (e.status === 'done') continue;
    try {
      trash([e.from], plan.projectId, home, path.basename(path.dirname(e.to)));
    } catch (err) {
      rollback(journal, undo);
      journal.status = 'rolled-back';
      save();
      throw moveError(err, path.basename(e.from));
    }
    e.status = 'done';
    save();
  }
  journal.status = 'done';
  save();
}

function walkFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    return d.isDirectory() ? walkFiles(full) : [full];
  });
}

// A file next to a known log, so a log created after the copy counts as a log too.
function isLogSibling(rel: string): boolean {
  const dir = path.dirname(rel);
  return APPEND_ONLY.some((name) => path.dirname(STATE_NAMES[name].rel) === dir);
}

// Log bytes written after the verify are copied from the trashed folder, so none are lost.
function tailSync(journal: Journal, projectId: string, home: string): void {
  const target = path.join(home, 'projects', projectId);
  for (const e of journal.entries) {
    if (!fs.existsSync(e.to)) continue;
    const dest = path.basename(e.from) === LEGACY_DIRS.state ? target : path.join(target, 'local');
    for (const file of walkFiles(e.to)) {
      const rel = path.relative(e.to, file);
      const copy = path.join(dest, rel);
      const missing = !fs.existsSync(copy);
      if (missing && isLogSibling(rel)) {
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        fs.copyFileSync(file, copy);
        continue;
      }
      if (!isAppendOnly(rel)) continue;
      const live = fs.readFileSync(file);
      const have = fs.statSync(copy).size;
      if (live.length > have) fs.appendFileSync(copy, live.subarray(have));
    }
  }
}

/** Moves the old folders to the trash all-or-nothing, then hides provider files via .git/info/exclude. */
export function applyRemoveOld(
  plan: RemovePlan,
  home = resolveStateHome(),
  trash: TrashFn = defaultTrash,
  ops: MoveOps = realOps,
  undo: Rename = fs.renameSync,
): void {
  if (!plan.ok) throw new Error(plan.reason);
  const existing = readJournal(home, plan.projectId);
  let journal = existing?.status === 'moving' ? existing : null;
  if (!journal) {
    preflight(plan.paths, ops);
    const dest = path.join(home, 'trash', plan.projectId, newStamp());
    const entries = plan.paths.map((from) => ({
      from,
      to: path.join(dest, path.basename(from)),
      status: 'pending' as const,
    }));
    journal = { status: 'moving', entries };
    writeJournal(home, plan.projectId, journal);
  }
  runMoves(journal, trash, plan, home, ops, undo);
  tailSync(journal, plan.projectId, home);
  hideProviderFiles(plan.projectRoot);
  trash.handOff?.(journal.entries.map((e) => e.to).filter((to) => fs.existsSync(to)));
}
