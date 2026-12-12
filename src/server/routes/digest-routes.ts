import fs from 'node:fs';
import { resolveState, statePath } from '../../modules/state/index.js';
import path from 'node:path';
import { listDigest, markSeen, type DigestKind, type DigestResult } from '../../core/review-digest.js';
import { runReviews } from '../../core/review/review-run.js';
import { undoDigestEntry } from '../../core/review/undo.js';
import type { ReviewKind } from '../../core/review/rubric.js';
import { resolvePerson } from '../../core/identity.js';
import { loadLearnings } from '../../modules/learning/index.js';
import { HttpError } from '../http-utils.js';

const DIGEST_KINDS = ['lesson', 'plan_change', 'style', 'escalation', 'task_add'];
const REVIEW_KINDS = ['lesson', 'plan_change', 'style', 'escalation'];
const LOCK_STALE_MS = 10 * 60 * 1000;
const AUTO_REVIEW_DELAY_MS = 5000;
const UNDO_CODES: Record<string, string> = { UNDO_DONE: 'ALREADY_UNDONE' };

/** Unreadable files are a server fault; every other digest refusal is the caller's. */
function unwrap<T>(result: DigestResult<T>): T {
  if (result.ok) return result.value;
  const status = /UNREADABLE/.test(result.code) ? 500 : 400;
  throw new HttpError(status, UNDO_CODES[result.code] ?? result.code, result.error);
}

/** GET /api/pipeline/digest */
export function handleDigest(root: string, params: URLSearchParams) {
  const kind = params.get('kind') ?? undefined;
  if (kind && !DIGEST_KINDS.includes(kind)) {
    throw new HttpError(400, 'VALIDATION_ERROR', `"kind" must be one of ${DIGEST_KINDS.join(', ')}`);
  }
  const unread = params.get('unread') === 'true';
  const { entries, unread: count } = unwrap(listDigest(root, { unread, kind: kind as DigestKind }));
  return { ok: true, entries, unread: count };
}

/** GET /api/pipeline/lessons/suggested: lessons drafted from candidates, with their evidence. */
export function handleSuggestedLessons(root: string) {
  const lessons = loadLearnings(root).learnings.filter((l) => l.source === 'suggested');
  return { ok: true, lessons };
}

/** POST /api/pipeline/digest/undo: the key check happens in the caller. */
export function handleDigestUndo(root: string, body: Record<string, unknown>) {
  if (typeof body.id !== 'string' || !body.id.trim()) {
    throw new HttpError(400, 'VALIDATION_ERROR', '"id" is required');
  }
  const entry = unwrap(undoDigestEntry(root, body.id.trim(), resolvePerson(root)));
  return { ok: true, entry, message: `Undid ${entry.id}.` };
}

/** POST /api/pipeline/digest/seen: the key check happens in the caller. */
export function handleDigestSeen(root: string, body: Record<string, unknown>) {
  const ids = body.ids;
  const valid = ids === 'all' || (Array.isArray(ids) && ids.every((i) => typeof i === 'string'));
  if (!valid) throw new HttpError(400, 'VALIDATION_ERROR', '"ids" must be "all" or an array of ids');
  return { ok: true, marked: unwrap(markSeen(root, ids as string[] | 'all', resolvePerson(root))) };
}

/** True while a run holds the review lock (a lock older than the stale limit is ignored). */
export function reviewBusy(root: string): boolean {
  try {
    return Date.now() - fs.statSync(statePath(resolveState(root), 'reviewLock')).mtimeMs < LOCK_STALE_MS;
  } catch {
    return false;
  }
}

/** POST /api/pipeline/review/run: starts one run in the background and answers at once. */
export function handleReviewRun(root: string, body: Record<string, unknown>) {
  const { ids, kind } = body;
  if (ids !== undefined && (!Array.isArray(ids) || !ids.every((i) => typeof i === 'string'))) {
    throw new HttpError(400, 'VALIDATION_ERROR', '"ids" must be an array of strings');
  }
  if (kind !== undefined && (typeof kind !== 'string' || !REVIEW_KINDS.includes(kind))) {
    throw new HttpError(400, 'VALIDATION_ERROR', `"kind" must be one of ${REVIEW_KINDS.join(', ')}`);
  }
  if (reviewBusy(root)) throw new HttpError(409, 'REVIEW_IN_PROGRESS', 'A review is already running.');
  runReviews(root, { ids: ids as string[] | undefined, kind: kind as ReviewKind | undefined })
    .catch((err) => console.error(`Review run failed: ${(err as Error).message}`));
  return { ok: true, started: true };
}

/** review.auto in the settings config; on unless it is false. */
export function autoReviewEnabled(root: string): boolean {
  try {
    const cfg = JSON.parse(fs.readFileSync(statePath(resolveState(root), 'config'), 'utf8'));
    return cfg?.review?.auto !== false;
  } catch {
    return true;
  }
}

/** Returns a scheduler that starts one review run 5 seconds after the last call. */
export function createAutoReview(root: string): () => void {
  let timer: NodeJS.Timeout | null = null;
  return () => {
    if (!autoReviewEnabled(root)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (reviewBusy(root)) return;
      runReviews(root).catch((err) => console.error(`Auto review failed: ${(err as Error).message}`));
    }, AUTO_REVIEW_DELAY_MS);
    timer.unref();
  };
}
