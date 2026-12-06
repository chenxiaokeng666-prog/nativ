// One resolver for state locations. Legacy mode only: .ai/, .nativ/ and .worktrees.
import path from 'node:path';
import { resolveMainRoot } from '../../core/root-resolver.js';
import { LEGACY_DIRS, STATE_NAMES, type StateKind, type StateName } from './state-names.js';

export interface StateLocation {
  mode: 'legacy' | 'external';
  projectRoot: string;
  projectId: string | null;
  stateDir: string;
  settingsDir: string;
  worktreesDir: string;
}

export function resolveState(startDir?: string): StateLocation {
  const projectRoot = resolveMainRoot(startDir);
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
  const target = path.resolve(absPath);
  if (path.basename(target).endsWith('.local.json') && isUnder(loc.settingsDir, target)) {
    return 'secret';
  }
  let best: { kind: StateKind; len: number } | null = null;
  for (const name of Object.keys(STATE_NAMES) as StateName[]) {
    if (name === 'localSettings') continue;
    const entry = STATE_NAMES[name];
    const full = statePath(loc, name);
    const hit = entry.isDir ? isUnder(full, target) || target === full : target === full;
    if (hit && (!best || full.length > best.len)) best = { kind: entry.kind, len: full.length };
  }
  return best ? best.kind : null;
}
