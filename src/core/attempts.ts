import { activeDelegation, type DelegationScope } from './delegation.js';
import { loadLedger, mutateLedger } from '../governor/store.js';

/** The gate blocks a task on this many consecutive failed checks. */
export const MAX_GATE_ATTEMPTS = 3;

export const MAX_GATE_TIMEOUTS = 2;

export interface GateAttempt {
  failures: number;
  timeouts?: number;
  /** True when this failure was the last allowed one. */
  exhausted: boolean;
}

const blank = () => ({ consecutiveFailures: 0, lastFailureTime: '', patchCount: 0 });

/** Counts one non-skipped gate run: a pass resets the counter, a failure adds one. */
export function recordGateResult(
  root: string,
  taskId: string,
  pass: boolean,
  timedOut = false,
): GateAttempt {
  return mutateLedger(root, (ledger) => {
    const entry = (ledger[taskId] ??= blank());
    if (timedOut) {
      entry.verifyTimeouts = (entry.verifyTimeouts ?? 0) + 1;
      const exhausted = entry.verifyTimeouts >= MAX_GATE_TIMEOUTS;
      if (exhausted) entry.attemptsBlockedAt = new Date().toISOString();
      return { failures: entry.verifyFailures ?? 0, timeouts: entry.verifyTimeouts, exhausted };
    }
    entry.verifyTimeouts = 0;
    if (pass) {
      entry.verifyFailures = 0;
      delete entry.attemptsBlockedAt;
      return { failures: 0, exhausted: false };
    }
    entry.verifyFailures = (entry.verifyFailures ?? 0) + 1;
    const exhausted = entry.verifyFailures >= MAX_GATE_ATTEMPTS;
    if (exhausted) entry.attemptsBlockedAt = new Date().toISOString();
    return { failures: entry.verifyFailures, exhausted };
  });
}

/** True when only a person may release the task: gate attempts or circuit breaker used up. */
export function humanOnlyRelease(root: string, taskId: string): boolean {
  const entry = loadLedger(root)[taskId];
  if (!entry) return false;
  return (entry.verifyFailures ?? 0) >= MAX_GATE_ATTEMPTS
    || (entry.verifyTimeouts ?? 0) >= MAX_GATE_TIMEOUTS
    || entry.consecutiveFailures >= MAX_GATE_ATTEMPTS;
}

/** The delegation that lets the PM release a task blocked by its attempts, or null. */
export function releaseDelegation(root: string, taskId: string): string | null {
  if (!humanOnlyRelease(root, taskId)) return null;
  return activeDelegation(root, 'release-blocked-task')?.id ?? null;
}

/** Clears the gate counter after a person released the task. */
export function resetAttempts(root: string, taskId: string): void {
  mutateLedger(root, (ledger) => {
    const entry = ledger[taskId];
    if (!entry) return;
    entry.verifyFailures = 0;
    entry.verifyTimeouts = 0;
    delete entry.attemptsBlockedAt;
  });
}

/** The PM acting under an owner delegation for `scope`, or null when none is active. */
export function delegatedPm<T extends { kind: string; role?: string }>(
  root: string, scope: DelegationScope, decider: T,
): (T & { delegationId: string }) | null {
  const delegation = activeDelegation(root, scope);
  if (!delegation) return null;
  if (decider.kind !== 'agent' || decider.role !== 'pm') return null;
  return { ...decider, delegationId: delegation.id };
}
