// The only reasons the loop stops, decided in code so the PM cannot skip or add one.
export interface StopState {
  blockedAfterChecks?: string[];
  destructiveDbChange?: boolean;
  missingCredential?: boolean;
  criticalEscalations?: string[];
  milestoneCheckFailures?: number;
  suspended?: boolean;
  usageLimit?: boolean;
  heldReviews?: string[];
}

export interface StopReason {
  code: string;
  message: string;
}

const has = (list?: string[]) => (list?.length ?? 0) > 0;

const RULES: { code: string; message: string; hit: (s: StopState) => boolean }[] = [
  {
    code: 'task-blocked',
    message: 'A task is blocked after three failed checks.',
    hit: (s) => has(s.blockedAfterChecks),
  },
  {
    code: 'destructive-db',
    message: 'A destructive database change needs the owner.',
    hit: (s) => s.destructiveDbChange === true,
  },
  {
    code: 'missing-credential',
    message: 'A credential is missing; only the owner can add it.',
    hit: (s) => s.missingCredential === true,
  },
  {
    code: 'critical-escalation',
    message: 'An escalation on the critical list needs the owner.',
    hit: (s) => has(s.criticalEscalations),
  },
  {
    code: 'milestone-check-failed',
    message: 'The milestone check failed twice.',
    hit: (s) => (s.milestoneCheckFailures ?? 0) >= 2,
  },
  {
    code: 'rights-suspended',
    message: 'The PM approval rights are suspended until the owner restores them.',
    hit: (s) => s.suspended === true,
  },
];

/** The first stop that applies, or null. A usage limit or a held review is never a stop. */
export function stopReason(state: StopState): StopReason | null {
  const rule = RULES.find((r) => r.hit(state));
  return rule ? { code: rule.code, message: rule.message } : null;
}

/** What the loop does next: stop for a rule, wait out a usage limit, or keep going. */
export function loopAction(state: StopState): 'stop' | 'wait' | 'continue' {
  if (stopReason(state)) return 'stop';
  return state.usageLimit ? 'wait' : 'continue';
}
