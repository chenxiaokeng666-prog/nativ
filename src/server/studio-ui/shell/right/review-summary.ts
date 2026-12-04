import { BULK_UNDO_MS, type BulkBatch } from '../../../../core/review/bulk.js';
import { esc } from './escape.js';

export interface ReviewSummaryProps {
  lessons: number;
  planChanges: number;
  batch: BulkBatch | null;
  hasKey: boolean;
  now: number;
}

export function undoOpen(batch: BulkBatch | null, now: number): boolean {
  if (!batch || batch.undoneAt) return false;
  return now - Date.parse(batch.at) < BULK_UNDO_MS;
}

function approvedHtml(batch: BulkBatch, hasKey: boolean): string {
  const undo = hasKey
    ? `<button type="button" class="btn outline" data-undo="${esc(batch.id)}">Undo</button>`
    : '';
  return `<div class="review-summary done"><strong>${batch.items.length} approved</strong>`
    + `<span>Undo for the next 10 minutes</span>${undo}</div>`;
}

function waitingHtml(p: ReviewSummaryProps): string {
  const total = p.lessons + p.planChanges;
  if (!total) return '';
  const button = p.hasKey
    ? '<button type="button" class="btn ok-outline" data-mark-all>Mark all good</button>'
    : '';
  return `<div class="review-summary"><strong>Review · ${total} waiting</strong>`
    + `<span>${p.lessons} lessons · ${p.planChanges} plan changes, all low risk</span>`
    + `${button}</div>`;
}

export function reviewSummaryHtml(props: ReviewSummaryProps): string {
  if (props.batch && undoOpen(props.batch, props.now)) {
    return approvedHtml(props.batch, props.hasKey);
  }
  return waitingHtml(props);
}
