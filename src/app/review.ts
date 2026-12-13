// Review use cases: decide a plan change, list the digest, mark seen, undo. Data only.
import {
  decidePlanChange, isRefusal, listDigest, markSeen, undoDigestEntry,
} from '../modules/governance/index.js';
import type {
  DecideOptions, PlanChange, PlanChangeDecision, DigestEntry, DigestKind, ReviewKind,
} from '../modules/governance/index.js';
import { refused, type Refused } from './task-shared.js';
import type { Rendered } from './task-text.js';

export function decideChange(
  root: string, id: string, decision: PlanChangeDecision, options: DecideOptions = {},
): { ok: true; change: PlanChange } | Refused {
  const result = decidePlanChange(root, id, decision, options);
  if (isRefusal(result)) return refused(result.code, result.message);
  return { ok: true, change: result };
}

export function listReviewDigest(
  root: string, filter: { unread?: boolean; kind?: DigestKind } = {},
): { ok: true; entries: DigestEntry[]; unread: number } | Refused {
  const res = listDigest(root, filter);
  if (!res.ok) return refused(res.code, res.error);
  return { ok: true, ...res.value };
}

export function markDigestSeen(
  root: string, ids: string[] | 'all', by?: string,
): { ok: true; marked: number } | Refused {
  const res = markSeen(root, ids, by);
  if (!res.ok) return refused(res.code, res.error);
  return { ok: true, marked: res.value };
}

export function undoDigest(root: string, id: string, by?: string): { ok: true; entry: DigestEntry } | Refused {
  const res = undoDigestEntry(root, id, by);
  if (!res.ok) return refused(res.code, res.error);
  return { ok: true, entry: res.value };
}

export const REVIEW_KINDS = ['lesson', 'plan_change', 'style', 'escalation'];
export const DIGEST_KINDS = [...REVIEW_KINDS, 'task_add'];

export interface ReviewInput {
  root: string;
  ids?: string[];
  kind?: string;
  max?: number | string;
  dryRun?: boolean;
  log: (message: string) => void;
}

export interface ReviewRunOptions {
  ids?: string[];
  kind?: ReviewKind;
  max?: number;
  dryRun?: boolean;
  deps: { log: (message: string) => void };
}

/** The reviewer runs elsewhere (execution), so the caller passes it in. */
export type ReviewRunner<O> = (root: string, options: ReviewRunOptions) => Promise<O[]>;

/** Checks the filters, then runs the reviews; the verdict comes only from the reviewer. */
export async function reviewProposals<O>(
  input: ReviewInput, run: ReviewRunner<O>,
): Promise<{ ok: true; outcomes: O[] } | Refused> {
  if (input.kind && !REVIEW_KINDS.includes(input.kind)) {
    return refused('bad_kind', `Unknown kind "${input.kind}". Valid kinds: ${REVIEW_KINDS.join(', ')}.`);
  }
  const max = input.max === undefined ? undefined : Number(input.max);
  if (max !== undefined && (!Number.isInteger(max) || max < 1)) {
    return refused('bad_max', '--max must be a positive whole number.');
  }
  const outcomes = await run(input.root, {
    ids: input.ids?.length ? input.ids : undefined,
    kind: input.kind as ReviewKind | undefined,
    max,
    dryRun: input.dryRun,
    deps: { log: input.log },
  });
  return { ok: true, outcomes };
}

/** The digest, with the kind checked first. */
export function readDigest(
  root: string, filter: { unread?: boolean; kind?: string } = {},
): { ok: true; entries: DigestEntry[]; unread: number } | Refused {
  if (filter.kind && !DIGEST_KINDS.includes(filter.kind)) {
    return refused('bad_kind', `Unknown kind "${filter.kind}". Valid kinds: ${DIGEST_KINDS.join(', ')}.`);
  }
  return listReviewDigest(root, { unread: filter.unread, kind: filter.kind as DigestKind | undefined });
}

/** One failed line for a refusal. */
export function renderRefused(r: Refused): Rendered {
  return { lines: [{ text: `✖ ${r.reason}`, err: true }], failed: true };
}
