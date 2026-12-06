/**
 * Spots shell commands that write into source files, which bypass the Edit and Write scope checks.
 * A pattern check on the command text: an obfuscated command can still slip past it.
 */

/** Formatters and builds that rewrite files on purpose. */
export const SHELL_EDIT_ALLOW = [
  /^(npx\s+)?prettier\b.*--write\b/,
  /^(npx\s+)?eslint\b.*--fix\b/,
  /^(npm|pnpm|yarn)\s+(run\s+)?(build|format|lint:fix|fmt)\b/,
  /^(npx\s+)?tsc\b/,
];

const WORKER_ROLES = new Set(['worker', 'nativ:worker']);
const IN_PLACE = /^(sed|perl)\b.*\s(-[a-zA-Z]*i[a-zA-Z]*|--in-place)(\s|=|$)/;
const INLINE_CODE = /^(node|deno|bun|python3?|py)\b.*\s(-e|-c|-p|--eval)(\s|$)/;
const WRITE_CALL = /writeFile|appendFile|createWriteStream|write_text|write_bytes|open\([^)]*['"][wa]\+?['"]/;
const REDIRECT = /(^|[^0-9&>])>>?\s*(["']?)([^\s;&|<>"']+)\2/g;
const TEE = /^tee\s+(-a\s+)?([^\s;&|<>]+)/;
const SINKS = new Set(['/dev/null', 'nul', '$null', '/dev/stderr', '/dev/stdout']);

export function isWorkerRole(role: string | undefined): boolean {
  return WORKER_ROLES.has((role ?? '').trim().toLowerCase());
}

// Splits on && || ; | and newlines; quoting is ignored, so this errs toward flagging.
function segments(command: string): string[] {
  return command.split(/&&|\|\||[;|\n]/).map((s) => s.trim()).filter(Boolean);
}

function redirectTargets(segment: string): string[] {
  const targets: string[] = [];
  for (const m of segment.matchAll(REDIRECT)) targets.push(m[3]);
  const tee = TEE.exec(segment);
  if (tee) targets.push(tee[2]);
  return targets.filter((t) => !t.startsWith('&') && !SINKS.has(t.toLowerCase()));
}

function segmentReason(segment: string, isTracked: (p: string) => boolean): string | null {
  if (SHELL_EDIT_ALLOW.some((re) => re.test(segment))) return null;
  if (IN_PLACE.test(segment)) return 'an in-place edit (sed -i or perl -i)';
  if (INLINE_CODE.test(segment) && WRITE_CALL.test(segment)) {
    return 'inline node or python code that writes a file';
  }
  const tracked = redirectTargets(segment).find((t) => isTracked(t));
  return tracked ? `a redirection into the tracked file ${tracked}` : null;
}

/**
 * The deny reason when a shell command writes into source files, else null.
 * `isTracked` says whether a path is a git-tracked file; it never reads file contents.
 */
export function shellEditReason(command: string, isTracked: (p: string) => boolean): string | null {
  for (const segment of segments(command)) {
    const what = segmentReason(segment, isTracked);
    if (!what) continue;
    return `nativ shell edit guard: this command makes ${what}. ` +
      'Change files with the Edit or Write tools so the scope check sees them.';
  }
  return null;
}
