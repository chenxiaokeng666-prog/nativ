// Pure right-panel chunk: Studio.right.needsYou.
export const needsYouScript = String.raw`  // ─── Right panel: needs you (pure) ──────────────────────────────────────────
  Studio.right = Studio.right || {};

  var NEEDS_KIND_LABEL = { provider_auth: 'Sign-in expired', locked_model: 'Credential' };
  var NEEDS_PENDING = { sign_in: 'Signing in...', move_provider: 'Moving...', use_fallback: 'Switching...' };
  var NEEDS_PAUSE_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"' +
    ' stroke-width="2" aria-hidden="true"><path d="M8 5v14M16 5v14"></path></svg>';

  function needsKindLine(card) {
    var label = NEEDS_KIND_LABEL[card.kind] || card.kind;
    return card.provider ? label + ' · ' + card.provider : label;
  }

  function needsButton(card, a, pending) {
    var cls = a.recommended ? 'btn primary' : 'btn outline';
    var busy = pending && pending[card.id + ':' + a.id];
    var label = busy ? (NEEDS_PENDING[a.id] || 'Working...') : a.recommended ? a.label + ' (Recommended)' : a.label;
    var provider = a.provider ? ' data-provider="' + esc(a.provider) + '"' : '';
    return '<button type="button" class="' + cls + '" data-card="' + esc(card.id) + '"' +
      ' data-action="' + esc(a.id) + '"' + provider + (busy ? ' disabled' : '') + '>' + esc(label) + '</button>';
  }

  function needsButtons(card, hasKey, pending) {
    if (!hasKey) return '';
    var html = card.actions.map(function (a) { return needsButton(card, a, pending); });
    return '<div class="card-actions">' + html.join('') + '</div>';
  }

  function needsCardHtml(card, hasKey, pending) {
    var icon = card.kind === 'provider_auth' ? NEEDS_PAUSE_ICON : '';
    var note = card.kind === 'provider_auth'
      ? '<div class="card-note">They resume on their own once you\'re signed in.</div>' : '';
    return '<article class="needs-card" data-kind="' + esc(card.kind) + '">' +
      '<div class="card-kind warn">' + icon + esc(needsKindLine(card)) + '</div>' +
      '<p>' + esc(card.message) + '</p>' + needsButtons(card, hasKey, pending) + note + '</article>';
  }

  function needsRowHtml(row) {
    return '<div class="needs-row" data-kind="' + esc(row.kind) + '">' + esc(row.text) + '</div>';
  }

  function needsStateHtml(props) {
    if (props.status === 'loading') {
      return '<h3>Needs you</h3><div class="skeleton"></div><div class="skeleton short"></div>';
    }
    if (props.status === 'error') {
      return '<h3>Needs you</h3><p class="bad" role="alert">Could not load: ' + esc(props.error || '') + '</p>' +
        '<button type="button" class="btn outline" data-act="retry" data-key="attention">Retry</button>';
    }
    return '';
  }

  /** props = { cards, rows: { id, kind, text }[], hasKey, pending?, status?: 'loading' | 'error', error? }. */
  Studio.right.needsYou = function (props) {
    var state = needsStateHtml(props);
    if (state) return '<section class="needs-you">' + state + '</section>';
    var open = props.cards.filter(function (c) { return !c.resolvedAt; });
    var count = open.length + props.rows.length;
    if (count === 0) {
      return '<section class="needs-you"><h3>Needs you</h3>' +
        '<p class="needs-empty">Nothing needs you.</p></section>';
    }
    var head = '<h3>Needs you <span class="pill bad" data-fact="needs-you">' + count + '</span></h3>';
    var cards = open.map(function (c) { return needsCardHtml(c, props.hasKey, props.pending); }).join('');
    return '<section class="needs-you">' + head + cards + props.rows.map(needsRowHtml).join('') + '</section>';
  };

`;
