// Plain-language text for a failed folder move during migration.
const LOCK_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** A lock error names what to close; any other error keeps its own message. */
export function moveError(err: unknown, folder: string): Error {
  const code = (err as NodeJS.ErrnoException).code ?? '';
  if (!LOCK_CODES.has(code)) return err instanceof Error ? err : new Error(String(err));
  return new Error(
    `Could not move ${folder}. Close Claude Code sessions and Studio that use this project, ` +
      'then run this again. Nothing was changed.',
  );
}
