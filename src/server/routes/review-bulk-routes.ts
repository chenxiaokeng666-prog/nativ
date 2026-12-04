import { BULK_UNDO_MS, bulkApprove, bulkUndo } from '../../core/review/bulk.js';
import { HttpError } from '../http-utils.js';

const UNDO_STATUS: Record<string, number> = { BATCH_NOT_FOUND: 404, UNDO_DONE: 409, UNDO_EXPIRED: 410 };

function readIds(body: Record<string, unknown>): string[] | undefined {
  if (body.ids === undefined) return undefined;
  const ids = body.ids;
  if (!Array.isArray(ids) || !ids.every((i) => typeof i === 'string')) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'ids must be an array of strings');
  }
  return ids as string[];
}

/** POST /api/pipeline/review/bulk: the key check happens in the caller. */
export function handleReviewBulk(root: string, body: Record<string, unknown>) {
  const result = bulkApprove(root, readIds(body));
  const batch = result.batch;
  const undoUntil = batch ? new Date(Date.parse(batch.at) + BULK_UNDO_MS).toISOString() : null;
  return {
    ok: true,
    batchId: batch?.id ?? null,
    approved: batch ? batch.items.map((i) => i.ref) : [],
    skipped: result.skipped.map((s) => ({ id: s.ref, reason: s.reason })),
    undoUntil,
  };
}

/** POST /api/pipeline/review/bulk/undo: the key check happens in the caller. */
export function handleReviewBulkUndo(root: string, body: Record<string, unknown>) {
  const batchId = body.batchId;
  if (typeof batchId !== 'string' || batchId === '') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'batchId is required');
  }
  const res = bulkUndo(root, batchId);
  if (!res.ok) throw new HttpError(UNDO_STATUS[res.code] ?? 400, res.code, res.error);
  return { ok: true, reverted: res.value.undone, failed: res.value.failed };
}
