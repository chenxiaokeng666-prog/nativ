// One resolver for state locations. Legacy mode only: .ai/, .nativ/ and .worktrees.
import path from 'node:path';
import fs from 'node:fs';
import { resolveGitMainRoot, resolveMainRoot } from '../../core/root-resolver.js';
import { readProjectId } from './project-id.js';
import { checkProject } from './project-registry.js';
import { canonicalPath } from './canonical-path.js';
import { resolveStateHome } from './state-home.js';
import { LEGACY_DIRS, STATE_NAMES, type StateKind, type StateName } from './state-names.js';

export interface StateLocation {
  mode: 'legacy' | 'external';
  projectRoot: string;
  projectId: string | null;
  stateDir: string;
  settingsDir: string;
  worktreesDir: string;
}

export interface ResolveOptions {
  home?: string; // the nativ home; defaults to resolveStateHome()
}

// Only .ai/ counts, as in bootstrapState: setup and local bookkeeping can leave a stray .nativ/.
function hasInTreeState(root: string): boolean {
  return fs.existsSync(path.join(root, LEGACY_DIRS.state));
}

// External mode needs a registered id for this exact checkout; otherwise null.
function resolveExternal(startDir: string | undefined, home?: string): StateLocation | null {
  const root = resolveGitMainRoot(startDir);
  if (!root) return null;
  const id = readProjectId(root);
  if (!id) return null;
  const nativHome = home ?? resolveStateHome();
  if (checkProject(nativHome, id, root).status !== 'same') return null;
  const stateDir = path.join(nativHome, 'projects', id);
  return {
    mode: 'external',
    projectRoot: root,
    projectId: id,
    stateDir,
    settingsDir: path.join(stateDir, 'local'),
    worktreesDir: path.join(nativHome, 'worktrees', id),
  };
}

export function resolveState(startDir?: string, options: ResolveOptions = {}): StateLocation {
  const projectRoot = resolveMainRoot(startDir);
  if (!hasInTreeState(projectRoot)) {
    const external = resolveExternal(startDir, options.home);
    if (external) return external;
  }
  return {
    mode: 'legacy',
    projectRoot,
    projectId: null,
    stateDir: path.join(projectRoot, LEGACY_DIRS.state),
    settingsDir: path.join(projectRoot, LEGACY_DIRS.settings),
    worktreesDir: path.join(projectRoot, LEGACY_DIRS.worktrees),
  };
}

export function statePath(loc: StateLocation, name: StateName): string {
  const entry = STATE_NAMES[name];
  const base = entry.root === 'state' ? loc.stateDir : loc.settingsDir;
  return path.join(base, entry.rel);
}

function isUnder(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Kind of the state file at absPath, or null when it is not state.
export function isStatePath(loc: StateLocation, absPath: string): StateKind | null {
  const target = canonicalPath(absPath);
  if (path.basename(target).endsWith('.local.json') && isUnder(canonicalPath(loc.settingsDir), target)) {
    return 'secret';
  }
  let best: { kind: StateKind; len: number } | null = null;
  for (const name of Object.keys(STATE_NAMES) as StateName[]) {
    if (name === 'localSettings') continue;
    const entry = STATE_NAMES[name];
    const full = canonicalPath(statePath(loc, name));
    const hit = entry.isDir ? isUnder(full, target) || target === full : target === full;
    if (hit && (!best || full.length > best.len)) best = { kind: entry.kind, len: full.length };
  }
  return best ? best.kind : null;
}

/**
 * Drops nativ's own bookkeeping (plan, ledger, telemetry, event log) from a list of paths relative
 * to root. Contracts, settings and secret files stay: a change to those is part of the work.
 */
export function withoutBookkeeping(root: string, files: string[]): string[] {
  const loc = resolveState(root);
  return files.filter((f) => {
    const kind = isStatePath(loc, path.resolve(root, f));
    return kind !== 'plan' && kind !== 'record';
  });
}

// Worktree folder of a task; the same shape in both layouts.
export function worktreeDirFor(loc: StateLocation, taskId: string): string {
  return path.join(loc.worktreesDir, `task-${taskId}`);
}

// Task id of a path inside a task worktree, or null when it is not in one.
export function taskOfWorktree(loc: StateLocation, absPath: string): string | null {
  const resolved = path.resolve(absPath);
  const rel = path.relative(canonicalPath(loc.worktreesDir), canonicalPath(resolved));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  // Count from the end so the id keeps the case of the input path.
  const depth = rel.split(path.sep).length;
  const parts = resolved.split(path.sep);
  const first = parts[parts.length - depth];
  return first.startsWith('task-') && first.length > 5 ? first.slice(5) : null;
}
