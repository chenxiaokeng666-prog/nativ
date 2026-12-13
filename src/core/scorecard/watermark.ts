// Scorecard watermark reader; kept free of the fold so the event hook stays light.
import fs from 'node:fs';
import { resolveState, statePath } from '../../modules/state/index.js';
import { resolveMainRoot } from '../root-resolver.js';

export const ROLLUP_VERSION = 1;

export function rollupPath(root: string): string {
  return statePath(resolveState(resolveMainRoot(root)), 'scorecard');
}

/** The watermark alone; null when the rollup is missing or unreadable. */
export function readCoveredThrough(root: string): string | null {
  try {
    const data = JSON.parse(fs.readFileSync(rollupPath(root), 'utf8'));
    if (data?.v !== ROLLUP_VERSION || typeof data.tasks !== 'object') return null;
    return data.coveredThrough ?? null;
  } catch {
    return null;
  }
}
