// Active-session warnings for migration; they never block copy or verify.
import { sessionWarnings } from './migrate-logs.js';

const CLOSE_ADVICE = 'Close Claude Code sessions and the Studio before migrating.';

/** Warnings from recent log writes and a live queue or Studio process. */
export function activeSessionWarnings(
  files: { path: string; mtimeMs: number }[],
  queue: { host?: string } | null,
): string[] {
  const warnings = sessionWarnings(files);
  if (queue) warnings.push('A live queue session is running');
  if (queue?.host === 'studio') warnings.push('The Studio session is running');
  if (warnings.length) warnings.push(CLOSE_ADVICE);
  return warnings;
}
