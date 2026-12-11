import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveState, worktreeDirFor } from '../../modules/state/index.js';
import { taskChanges } from './git-changes.js';

export interface AttemptFacts {
  filesHash: string;
  lines: number;
}

/**
 * A hash of the task's changed files (names and bytes) and their added plus removed lines.
 * Only the hash and the count leave this function, never a path or content.
 */
export async function attemptFacts(root: string, taskId: string): Promise<AttemptFacts | null> {
  try {
    const changes = await taskChanges(root, taskId);
    const wt = changes.scope === 'worktree';
    const cwd = wt ? worktreeDirFor(resolveState(root), taskId) : root;
    const hash = createHash('sha256');
    let lines = 0;
    const files = [...changes.files].sort((a, b) => a.path.localeCompare(b.path));
    for (const f of files) {
      lines += f.added + f.removed;
      hash.update(`${f.path}\0${f.status}\0`);
      hash.update(readOrEmpty(path.join(cwd, f.path)));
      hash.update('\0');
    }
    return { filesHash: hash.digest('hex').slice(0, 16), lines };
  } catch {
    // No baseline or no git: the attempt simply carries no facts.
    return null;
  }
}

/** A deleted file has no bytes; its status is already in the hash. */
function readOrEmpty(file: string): Buffer {
  try {
    return fs.readFileSync(file);
  } catch {
    return Buffer.alloc(0);
  }
}
