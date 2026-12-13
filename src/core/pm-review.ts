import type { Actor } from './approval-types.js';

/** Architect review of PM proposals (decided D5): the PM's own proposals and rate-flagged ones. */

const WINDOW = 20;
const MAX_APPROVAL_RATE = 0.9;

export type ReviewVerdict = 'approve' | 'reject' | 'block';

export interface ReviewInput {
  /** What the PM decided about the proposal. */
  pm: 'approve' | 'reject';
  /** What the architect reviewer said. */
  reviewer: ReviewVerdict;
  pmModel: string;
  reviewerModel: string;
}

export interface ReviewResult {
  result: 'approved' | 'rejected' | 'blocked' | 'human';
  reason: string;
}

/** True when the last 20 decisions (true = approved) are approved more than 90% of the time. */
export function approvalRateFlagged(recent: boolean[]): boolean {
  const last = recent.slice(-WINDOW);
  if (last.length < WINDOW) return false;
  return last.filter(Boolean).length / last.length > MAX_APPROVAL_RATE;
}

/** PM proposals always need architect review; others only when the approval rate is flagged. */
export function reviewRequired(proposer: Actor, recent: boolean[]): boolean {
  if (proposer.role === 'pm') return true;
  return approvalRateFlagged(recent);
}

/** A block is final: the PM cannot turn it into an approval; a PM approval against it goes to the human. */
export function reviewOutcome(input: ReviewInput): ReviewResult {
  if (input.reviewerModel === input.pmModel) {
    return { result: 'human', reason: 'reviewer-same-model' };
  }
  if (input.reviewer === 'block') {
    if (input.pm === 'approve') return { result: 'human', reason: 'pm-disagrees-with-block' };
    return { result: 'blocked', reason: 'architect-block' };
  }
  if (input.reviewer === 'reject' || input.pm === 'reject') {
    return { result: 'rejected', reason: 'rejected' };
  }
  return { result: 'approved', reason: 'architect-approved' };
}
