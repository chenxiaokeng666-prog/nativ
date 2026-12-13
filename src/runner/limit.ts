import { resolveMainRoot } from '../core/root-resolver.js';
import { loadSettings } from '../core/settings/load.js';
import { SETTINGS_DEFAULTS } from '../core/settings/schema.js';

/** First probe wait when no setting is given; matches limits.cooldownMinutes.default. */
export const DEFAULT_PROBE_START_MS = SETTINGS_DEFAULTS.limits.cooldownMinutes.default * 60_000;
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

/** The wait in ms for a provider: its override, else the default (limits.cooldownMinutes). */
export function cooldownMsFor(minutes: Record<string, number>, providerId: string): number {
  return (minutes[providerId] ?? minutes.default) * 60_000;
}

/**
 * Reads limits.cooldownMinutes for a provider. An invalid value throws naming the key, so call
 * this where the caller already handles errors (a run start), not in a timer or a limit handler.
 */
export function readCooldownMs(root: string, providerId: string): number {
  return cooldownMsFor(loadSettings(resolveMainRoot(root)).limits.cooldownMinutes, providerId);
}

/** Wait before probe number `failures` (0 = first): the start wait, doubling, capped at 4 hours. */
export function probeWaitMs(failures: number, startMs: number = DEFAULT_PROBE_START_MS): number {
  const wait = startMs * 2 ** Math.max(0, failures);
  return Math.min(wait, MAX_PROBE_WAIT_MS);
}
