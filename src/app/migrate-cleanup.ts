// Migration step 4: re-verify, then move the old in-tree folders to the trash and drop the managed
// .gitignore block. Reads the manifest only through migrate.ts, which stays its single writer.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { LEGACY_DIRS, readProjectId, resolveState, resolveStateHome } from '../modules/state/index.js';
import { removeBlock } from '../modules/setup/index.js';
import { findBlockers, migrateVerify } from './migrate.js';

export type TrashFn = (paths: string[], id: string, home: string) => void;

export type RemovePlan =
  | { ok: false; reason: string }
  | { ok: true; projectRoot: string; projectId: string; paths: string[]; checked: number };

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

/** The platform trash; where none works the folder moves to <home>/trash/<id>/<timestamp>/. */
export function makeTrash(system: (file: string) => boolean): TrashFn {
  return (paths, id, home) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const file of paths) {
      if (system(file)) continue;
      moveInto(file, path.join(home, 'trash', id, stamp));
    }
  };
}

export const defaultTrash: TrashFn = makeTrash(systemTrash);

/** Re-verifies the copy and lists what would be moved. A failed verify changes nothing. */
export function planRemoveOld(startDir?: string, home = resolveStateHome()): RemovePlan {
  const loc = resolveState(startDir, { home });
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

/** Moves the old folders to the trash, then removes the managed .gitignore block. */
export function applyRemoveOld(plan: RemovePlan, home = resolveStateHome(), trash: TrashFn = defaultTrash): void {
  if (!plan.ok) throw new Error(plan.reason);
  trash(plan.paths, plan.projectId, home);
  dropGitignoreBlock(plan.projectRoot);
}
