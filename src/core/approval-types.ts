/** Shared types for the approval matrix; later approval tasks build on these. */

export type Approver = 'pm' | 'architect' | 'human';

export type ApprovalAction =
  | { kind: 'plan-agree' }
  | { kind: 'contract-change' }
  | { kind: 'plan-change' }
  | { kind: 'new-milestone' }
  | { kind: 'drop-milestone' }
  | { kind: 'lesson' }
  | { kind: 'style-decision' }
  | { kind: 'escalation' }
  | { kind: 'worker-answer' }
  | { kind: 'verify-command' }
  | { kind: 'destructive-db' }
  | { kind: 'credential' }
  | { kind: 'release' }
  | { kind: 'guardrail' };

/** Facts the matrix needs; the agreement result is passed in, never read here. */
export interface ApprovalContext {
  /** The change stays inside the agreed milestones and goals. */
  insideAgreement?: boolean;
  oldCommand?: string;
  newCommand?: string;
  /** Model the proposing PM runs on. */
  pmModel?: string;
}

/** Who proposed or approves: a role plus an agent or run id. */
export interface Actor {
  role: string;
  id: string;
}

/** Who must review a proposal and, for a PM proposal, which model may not. */
export interface ReviewGate {
  approver: Approver;
  notModel?: string;
}
