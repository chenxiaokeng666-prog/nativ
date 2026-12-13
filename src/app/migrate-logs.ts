// Append-only handling for migration: match logs, check a copy is a prefix of the live file.
import { APPEND_ONLY, STATE_NAMES } from '../modules/state/index.js';

/** True when the side-relative path is, or sits inside, an append-only entry. */
export function isAppendOnly(relPath: string): boolean {
  const padded = `/${relPath}/`;
  return APPEND_ONLY.some((name) => padded.includes(`/${STATE_NAMES[name].rel}/`));
}

/** True when `copy` is the first bytes of `live`. */
export function isPrefix(copy: Buffer, live: Buffer): boolean {
  return copy.length <= live.length && live.subarray(0, copy.length).equals(copy);
}

const ACTIVE_SECONDS = 120;

/** Warns when a log was written recently, which hints at a running session. */
export function sessionWarnings(files: { path: string; mtimeMs: number }[]): string[] {
  const cutoff = Date.now() - ACTIVE_SECONDS * 1000;
  const recent = files.filter((f) => isAppendOnly(f.path) && f.mtimeMs > cutoff);
  if (!recent.length) return [];
  return [`A session may be running: ${recent.length} log(s) were written in the last 2 minutes`];
}
