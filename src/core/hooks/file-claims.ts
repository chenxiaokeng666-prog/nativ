// File claims across agent CLIs: which session started each task, so one agent's writes never land in
// files another agent's in-progress task holds. Written by the post-tool hook, read by the write guard.
import fs from 'node:fs';
import path from 'node:path';
import { parseJsonLoose } from '../json-loose.js';
import { withFileLockSync, writeJsonAtomicSync } from '../lock-manager.js';
import { resolveState, statePath } from '../../modules/state/state-paths.js';

export interface TaskClaim {
  /** The hook payload's session id of the agent that ran `nativ task start`. */
  session: string;
  /** The CLI dialect the start came through: claude, codex, gemini, antigravity, ... */
  cli?: string;
  agent?: string;
  at: string;
}

export type TaskClaims = Record<string, TaskClaim>;

/** Older claims are dropped past this, so the file stays small. */
export const MAX_CLAIMS = 200;

function claimsFile(root: string): string {
  return statePath(resolveState(root), 'claims');
}

function isClaim(v: unknown): v is TaskClaim {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return typeof c.session === 'string' && c.session.length > 0 && typeof c.at === 'string';
}

function readFile(file: string): TaskClaims {
  try {
    const raw = parseJsonLoose<Record<string, unknown>>(fs.readFileSync(file, 'utf8'));
    const out: TaskClaims = {};
    for (const [id, v] of Object.entries(raw ?? {})) if (isClaim(v)) out[id] = v;
    return out;
  } catch {
    return {};
  }
}

/** Every recorded claim; unreadable or missing state gives none. */
export function readTaskClaims(root: string): TaskClaims {
  return readFile(claimsFile(root));
}

/** Records that `claim.session` started the task; the latest start of a task wins. Never throws. */
export function recordTaskClaim(root: string, taskId: string, claim: TaskClaim): boolean {
  if (!taskId || !claim.session) return false;
  const file = claimsFile(root);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    withFileLockSync(file, () => {
      const claims = readFile(file);
      delete claims[taskId];
      claims[taskId] = claim;
      const kept = Object.entries(claims).sort(([, a], [, b]) => a.at.localeCompare(b.at)).slice(-MAX_CLAIMS);
      writeJsonAtomicSync(file, Object.fromEntries(kept));
    });
    return true;
  } catch {
    return false;
  }
}
