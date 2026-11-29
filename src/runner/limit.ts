/** Wait before the first probe when a limit gives no reset time. */
export const DEFAULT_LIMIT_COOLDOWN_MS = 20 * 60_000;
export const MAX_PROBE_WAIT_MS = 4 * 60 * 60_000;

export const LIMIT_PATTERN = /usage limit|rate.?limit|limit reached|too many requests|overloaded|quota/i;

/**
 * Pulls a reset time out of a limit message when there is one: an epoch after a pipe
 * ("Claude usage limit reached|1760000000"), the format Claude Code has used for subscription limits.
 */
export function parseLimitRetryAfter(text: string, now: number): number | undefined {
  const epoch = /\|(\d{10})\b/.exec(text);
  if (!epoch) return undefined;
  const wait = Number(epoch[1]) * 1000 - now;
  return wait > 0 ? wait : undefined;
}

export interface LimitInput {
  resultIsError?: boolean;
  apiErrorStatus?: number | null;
  text?: string;
  stderr?: string;
}

export type LimitDetection = { limited: false } | { limited: true; resumeAt: number | null };

/** Decides whether a run's result is a usage limit; resumeAt is an epoch in ms, or null. */
export function detectLimit(input: LimitInput, now: number): LimitDetection {
  const detail = `${input.text ?? ''} ${input.stderr ?? ''}`.trim();
  const byStatus = input.resultIsError === true && input.apiErrorStatus === 429;
  const byText = LIMIT_PATTERN.test(detail);
  if (!byStatus && !byText) return { limited: false };
  const wait = parseLimitRetryAfter(detail, now);
  return { limited: true, resumeAt: wait === undefined ? null : now + wait };
}

/** Wait before probe number `failures` (0 = first): 20 minutes, doubling, capped at 4 hours. */
export function probeWaitMs(failures: number): number {
  const wait = DEFAULT_LIMIT_COOLDOWN_MS * 2 ** Math.max(0, failures);
  return Math.min(wait, MAX_PROBE_WAIT_MS);
}
