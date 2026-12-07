// Review use cases: decide a plan change, list the digest, mark seen, undo. Data only.
import {
  decidePlanChange, isRefusal, listDigest, markSeen, undoDigestEntry,
} from '../modules/governance/index.js';
import type {
  DecideOptions, PlanChange, PlanChangeDecision, DigestEntry, DigestKind,
} from '../modules/governance/index.js';
import { refused, type Refused } from './task-shared.js';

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
