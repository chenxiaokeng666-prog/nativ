// Where and forget use cases: report the state location, remove external state on purpose.
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveState, unregisterProject, clearProjectId, LEGACY_DIRS, resolveGitMainRoot, readProjectId,
  checkProject, resolveStateHome,
} from '../modules/state/index.js';
import type { StateLocation } from '../modules/state/index.js';
import { planStore } from '../modules/plan/index.js';

export interface WhereReport {
  mode: 'legacy' | 'external' | 'unmanaged';
  projectRoot: string;
  projectId: string | null;
  stateDir: string;
  worktreesDir: string;
  sizeBytes: number;
  legacyFolderExists: boolean;
  notesDir?: string; // unmanaged only: notes kept in the nativ home until init
  registryNote?: string; // unmanaged only: the git config id belongs to another folder
}

function registryNoteFor(startDir: string | undefined, home?: string): string | undefined {
  const root = resolveGitMainRoot(startDir);
  const id = root ? readProjectId(root) : null;
  if (!root || !id) return undefined;
  const check = checkProject(home ?? resolveStateHome(), id, root);
  if (check.status === 'moved') {
    return `This id is registered for ${check.oldRoot}, which is gone. Run \`nativ init\` to reconnect a moved folder.`;
  }
  if (check.status === 'copy') {
    return `This id is registered for ${check.oldRoot}. Run \`nativ init --new-id\` to give a copy its own state.`;
  }
  return undefined;
}

export function folderSize(dir: string): number {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    total += entry.isDirectory() ? folderSize(full) : fs.statSync(full).size;
  }
  return total;
}

export function whereReport(startDir?: string, home?: string): WhereReport {
  const loc = resolveState(startDir, { home });
  const legacyDirs = [LEGACY_DIRS.state, LEGACY_DIRS.settings];
  const legacy = legacyDirs.some((d) => fs.existsSync(path.join(loc.projectRoot, d)));
  if (loc.mode === 'unmanaged') {
    return {
      mode: 'unmanaged',
      projectRoot: loc.projectRoot,
      projectId: null,
      stateDir: loc.stateDir,
      worktreesDir: loc.worktreesDir,
      sizeBytes: 0,
      legacyFolderExists: false,
      notesDir: loc.stateDir,
      registryNote: registryNoteFor(startDir, home),
    };
  }
  return {
    mode: loc.mode,
    projectRoot: loc.projectRoot,
    projectId: loc.projectId,
    stateDir: loc.stateDir,
    worktreesDir: loc.worktreesDir,
    sizeBytes: folderSize(loc.stateDir) + folderSize(loc.worktreesDir),
    legacyFolderExists: legacy,
  };
}

export type ForgetPlan =
  | { ok: true; loc: StateLocation; projectId: string; sizeBytes: number }
  | { ok: false; reason: string };

function inProgressTasks(loc: StateLocation): string[] {
  const plan = planStore.readPlan(loc.projectRoot);
  if (!plan) return [];
  return plan.milestones.flatMap((m) => m.tasks).filter((t) => t.status === 'in_progress').map((t) => t.id);
}

function hasWorktrees(dir: string): boolean {
  return fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
}

/** Decides whether forget may run, and what it would remove. Changes nothing. */
export function planForget(startDir?: string, home?: string): ForgetPlan {
  const loc = resolveState(startDir, { home });
  if (loc.mode === 'unmanaged') {
    return { ok: false, reason: 'This folder is not a nativ project; nothing to forget.' };
  }
  if (loc.mode === 'legacy' || !loc.projectId) {
    const reason = 'This project keeps its state inside the folder (legacy mode); forget never removes it.';
    return { ok: false, reason };
  }
  const busy = inProgressTasks(loc);
  if (busy.length) return { ok: false, reason: `Task in progress: ${busy.join(', ')}. Finish or reclaim it first.` };
  if (hasWorktrees(loc.worktreesDir)) {
    return { ok: false, reason: `Worktrees exist in ${loc.worktreesDir}. Merge or remove them first.` };
  }
  const sizeBytes = folderSize(loc.stateDir) + folderSize(loc.worktreesDir);
  return { ok: true, loc, projectId: loc.projectId, sizeBytes };
}

/** Removes the external state, the worktrees folder and the registry entry; unsets the id. */
export function applyForget(plan: Extract<ForgetPlan, { ok: true }>, home: string): void {
  const { loc, projectId } = plan;
  fs.rmSync(loc.stateDir, { recursive: true, force: true });
  fs.rmSync(loc.worktreesDir, { recursive: true, force: true });
  unregisterProject(home, projectId);
  clearProjectId(loc.projectRoot);
}
