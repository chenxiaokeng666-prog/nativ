// Migration step 4: re-verify, then move the old in-tree folders to the trash and drop the managed
// .gitignore block. Reads the manifest only through migrate.ts, which stays its single writer.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { LEGACY_DIRS, readProjectId, resolveState, resolveStateHome } from '../modules/state/index.js';
import { removeBlock } from '../modules/setup/index.js';
import { findBlockers, migrateVerify } from './migrate.js';
import { moveError } from './migrate-errors.js';
import { readJournal, writeJournal, type Journal } from './migrate-journal.js';

export type TrashFn = (paths: string[], id: string, home: string, stamp?: string) => void;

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

/** The platform trash; where none works the folder moves to <home>/trash/<id>/<timestamp>/. */
export function makeTrash(system: (file: string) => boolean, ops: MoveOps = realOps): TrashFn {
  return (paths, id, home, when) => {
    const stamp = when ?? newStamp();
    for (const file of paths) {
      if (system(file)) continue;
      moveInto(file, path.join(home, 'trash', id, stamp), ops);
    }
  };
}

export const defaultTrash: TrashFn = makeTrash(systemTrash);

/** Re-verifies the copy and lists what would be moved. A failed verify changes nothing. */
export function planRemoveOld(startDir?: string, home = resolveStateHome()): RemovePlan {
  const loc = resolveState(startDir, { home });
  const pending = resumePlan(loc.projectRoot, home);
  if (pending) return pending;
  if (loc.mode === 'external') return { ok: false, reason: 'This project already keeps its state outside.' };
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

function dropGitignoreBlock(root: string): void {
  const file = path.join(root, '.gitignore');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  const next = removeBlock(text);
  if (next !== text) fs.writeFileSync(file, next);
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

function rollback(journal: Journal): void {
  for (const e of [...journal.entries].reverse()) {
    if (e.status === 'done' && fs.existsSync(e.to)) fs.renameSync(e.to, e.from);
  }
}

function runMoves(journal: Journal, trash: TrashFn, plan: { projectId: string }, home: string, ops: MoveOps): void {
  const save = (): void => writeJournal(home, plan.projectId, journal);
  for (const e of journal.entries) {
    if (e.status === 'done') continue;
    try {
      trash([e.from], plan.projectId, home, path.basename(path.dirname(e.to)));
    } catch (err) {
      rollback(journal);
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

/** Moves the old folders to the trash all-or-nothing, then removes the managed .gitignore block. */
export function applyRemoveOld(
  plan: RemovePlan,
  home = resolveStateHome(),
  trash: TrashFn = defaultTrash,
  ops: MoveOps = realOps,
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
  runMoves(journal, trash, plan, home, ops);
  dropGitignoreBlock(plan.projectRoot);
}
