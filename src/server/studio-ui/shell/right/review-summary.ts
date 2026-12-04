// Pure right-panel chunk: Studio.right.reviewSummary.
import { BULK_UNDO_MS } from '../../../../core/review/bulk.js';

// The undo window is injected from BULK_UNDO_MS so there is one source of truth.
export const reviewSummaryScript = String.raw`  // ─── Right panel: review summary (pure) ─────────────────────────────────────
  Studio.right = Studio.right || {};

` + 'var REVIEW_UNDO_MS = ' + BULK_UNDO_MS + ';' + String.raw`

  function reviewUndoOpen(batch, now) {
    if (!batch || batch.undoneAt) return false;
    return now - Date.parse(batch.at) < REVIEW_UNDO_MS;
  }

  function reviewApprovedHtml(batch, hasKey) {
    var undo = hasKey
      ? '<button type="button" class="btn outline" data-act="rv-bulk-undo" data-undo="' + esc(batch.id) + '">Undo</button>'
      : '';
    return '<div class="review-summary done"><strong>' + batch.items.length + ' approved</strong>' +
      '<span>Undo for the next 10 minutes</span>' + undo + '</div>';
  }

  function reviewWaitingHtml(p) {
    var total = p.lessons + p.planChanges;
    if (!total) return '';
    var button = p.hasKey
      ? '<button type="button" class="btn ok-outline" data-act="rv-bulk">Mark all good</button>'
      : '';
    return '<div class="review-summary"><strong>Review · ' + total + ' waiting</strong>' +
      '<span>' + p.lessons + ' lessons · ' + p.planChanges + ' plan changes, all low risk</span>' +
      button + '</div>';
  }

  /** props = { lessons, planChanges, batch: BulkBatch | null, hasKey, now }. */
  Studio.right.reviewSummary = function (props) {
    if (props.batch && reviewUndoOpen(props.batch, props.now)) {
      return reviewApprovedHtml(props.batch, props.hasKey);
    }
    return reviewWaitingHtml(props);
  };

`;
