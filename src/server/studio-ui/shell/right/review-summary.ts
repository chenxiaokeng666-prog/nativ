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
    if (batch.pending) {
      return '<div class="review-summary done"><div class="rv-text"><strong>Approving...</strong></div></div>';
    }
    var undo = hasKey
      ? '<button type="button" class="btn outline" data-act="rv-bulk-undo" data-undo="' + esc(batch.id) + '">Undo</button>'
      : '';
    return '<div class="review-summary done"><div class="rv-text"><strong>' + batch.items.length + ' approved</strong>' +
      '<span>Undo for the next 10 minutes</span></div>' + undo + '</div>';
  }

  function reviewParts(p) {
    var parts = [];
    if (p.lessons) parts.push(p.lessons + (p.lessons === 1 ? ' lesson' : ' lessons'));
    if (p.planChanges) parts.push(p.planChanges + (p.planChanges === 1 ? ' plan change' : ' plan changes'));
    if (p.escalations) parts.push(p.escalations + (p.escalations === 1 ? ' escalation' : ' escalations'));
    return parts.join(' · ');
  }

  function reviewWaitingHtml(p) {
    var total = p.lessons + p.planChanges + (p.escalations || 0);
    if (!total) return '';
    var held = p.held || 0;
    var button = p.hasKey && total > held
      ? '<button type="button" class="btn ok-outline" data-act="rv-bulk">Mark all good</button>'
      : '';
    var sub = reviewParts(p) + (held ? '' : ', all low risk');
    return '<div class="review-summary"><div class="rv-text"><strong data-fact="review-count" data-count="' +
      total + '">Review · ' + total + ' waiting</strong><span>' + sub + '</span></div>' + button + '</div>';
  }

  /** props = { lessons, planChanges, escalations?, held? (rows that are not low risk), batch, hasKey, now }. */
  Studio.right.reviewSummary = function (props) {
    if (props.batch && (props.batch.pending || reviewUndoOpen(props.batch, props.now))) {
      return reviewApprovedHtml(props.batch, props.hasKey);
    }
    return reviewWaitingHtml(props);
  };

`;
