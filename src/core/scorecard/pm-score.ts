import { ownerAgreement, renderOwnerAgreement, type ShadowEntry } from '../owner-profile.js';

/** PM score from a list of decisions (decided D4). Pure: the caller reads the decisions. */

const WINDOW = 20;
const MAX_APPROVAL_RATE = 0.9;
const REVIEW_WHEN_FLAGGED = 10;
const MIN_READ_SECONDS: Record<string, number> = { lesson: 5, answer: 5, plan_change: 10, settle: 10 };
const DEFAULT_MIN_READ = 10;
const PENALTY = { undone: 30, firstAttemptFailed: 20, finding: 10 };

export interface PmDecision {
  kind: string;
  approved: boolean;
  /** Seconds between showing the proposal and the decision; unknown when absent. */
  readSeconds?: number;
  reason?: string;
  milestone?: string;
  undone?: boolean;
  firstAttemptFailed?: boolean;
  finding?: boolean;
}

export interface KindSpeed { count: number; avgSeconds: number }
export interface MilestoneScore { milestone: string; score: number }

export interface PmScore {
  total: number;
  approvalRate: number;
  flagged: boolean;
  /** How many of the next decisions go to architect review. */
  reviewNext: number;
  speed: Record<string, KindSpeed>;
  tooFast: number;
  sameReasons: number;
  outcomes: MilestoneScore[];
  /** Lowest milestone score, 100 when there are none. */
  score: number;
}

function approvalRate(decisions: PmDecision[]): number {
  const last = decisions.slice(-WINDOW);
  if (last.length === 0) return 0;
  return last.filter((d) => d.approved).length / last.length;
}

function speedByKind(decisions: PmDecision[]): Record<string, KindSpeed> {
  const sums: Record<string, { count: number; total: number }> = {};
  for (const d of decisions) {
    if (d.readSeconds === undefined) continue;
    const s = sums[d.kind] ?? { count: 0, total: 0 };
    s.count += 1;
    s.total += d.readSeconds;
    sums[d.kind] = s;
  }
  const out: Record<string, KindSpeed> = {};
  for (const [kind, s] of Object.entries(sums)) out[kind] = { count: s.count, avgSeconds: s.total / s.count };
  return out;
}

function countTooFast(decisions: PmDecision[]): number {
  return decisions.filter((d) => {
    if (d.readSeconds === undefined) return false;
    return d.readSeconds < (MIN_READ_SECONDS[d.kind] ?? DEFAULT_MIN_READ);
  }).length;
}

function countSameReasons(decisions: PmDecision[]): number {
  const seen = new Set<string>();
  let same = 0;
  for (const d of decisions) {
    const reason = d.reason?.trim().toLowerCase();
    if (!reason) continue;
    if (seen.has(reason)) same += 1;
    seen.add(reason);
  }
  return same;
}

function milestoneScores(decisions: PmDecision[]): MilestoneScore[] {
  const scores = new Map<string, number>();
  for (const d of decisions) {
    const key = d.milestone ?? 'none';
    let score = scores.get(key) ?? 100;
    if (d.undone) score -= PENALTY.undone;
    if (d.firstAttemptFailed) score -= PENALTY.firstAttemptFailed;
    if (d.finding) score -= PENALTY.finding;
    scores.set(key, Math.max(0, score));
  }
  return [...scores].map(([milestone, score]) => ({ milestone, score }));
}

/** A lower score only adds decisions to review; it never takes any off the rate flag's share. */
export function reviewShare(score: number, flaggedShare: number): number {
  const bad = Math.max(0, Math.min(100, 100 - score));
  return Math.max(flaggedShare, Math.ceil(bad / 10));
}

export function pmScore(decisions: PmDecision[]): PmScore {
  const rate = approvalRate(decisions);
  const flagged = decisions.slice(-WINDOW).length >= WINDOW && rate > MAX_APPROVAL_RATE;
  const outcomes = milestoneScores(decisions);
  const score = outcomes.length ? Math.min(...outcomes.map((o) => o.score)) : 100;
  const reviewNext = reviewShare(score, flagged ? REVIEW_WHEN_FLAGGED : 0);
  return {
    total: decisions.length, approvalRate: rate, flagged, reviewNext,
    speed: speedByKind(decisions), tooFast: countTooFast(decisions),
    sameReasons: countSameReasons(decisions), outcomes, score,
  };
}

/** The PM section as plain lines, shared by scorecard --pm and the digest. */
export function renderPmSection(s: PmScore): string {
  const pct = Math.round(s.approvalRate * 100);
  return [
    `Approval rate: ${pct}% of the last ${Math.min(s.total, WINDOW)} decisions`,
    `Flags: ${s.flagged ? 'rate flagged' : 'rate ok'}, ${s.tooFast} too fast, ${s.sameReasons} same reason`,
    `Score: ${s.score}/100, next ${s.reviewNext} decisions reviewed`,
  ].join('\n');
}

/** The shadow-mode owner prediction line for scorecard --pm. */
export function renderOwnerShadow(entries: ShadowEntry[]): string {
  return renderOwnerAgreement(ownerAgreement(entries));
}
