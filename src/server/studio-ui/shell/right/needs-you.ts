// Pure right-panel chunk: Studio.right.needsYou.
export const needsYouScript = String.raw`  // ─── Right panel: needs you (pure) ──────────────────────────────────────────
  Studio.right = Studio.right || {};

  var NEEDS_KIND_LABEL = { provider_auth: 'Sign-in expired', locked_model: 'Model locked' };

  function needsKindLine(card) {
    var label = NEEDS_KIND_LABEL[card.kind] || card.kind;
    return card.provider ? label + ' · ' + card.provider : label;
  }

  function needsButtons(card, hasKey) {
    if (!hasKey) return '';
    var html = card.actions.map(function (a) {
      var cls = a.recommended ? 'btn primary' : 'btn outline';
      var label = a.recommended ? a.label + ' (Recommended)' : a.label;
      return '<button type="button" class="' + cls + '" data-card="' + esc(card.id) + '"' +
        ' data-action="' + esc(a.id) + '">' + esc(label) + '</button>';
    });
    return '<div class="card-actions">' + html.join('') + '</div>';
  }

  function needsCardHtml(card, hasKey) {
    return '<article class="needs-card" data-kind="' + esc(card.kind) + '">' +
      '<div class="card-kind warn">' + esc(needsKindLine(card)) + '</div>' +
      '<p>' + esc(card.message) + '</p>' + needsButtons(card, hasKey) + '</article>';
  }

  function needsRowHtml(row) {
    return '<div class="needs-row" data-kind="' + esc(row.kind) + '">' + esc(row.text) + '</div>';
  }

  /** props = { cards: AttentionCard[], rows: { id, kind, text }[], hasKey }. */
  Studio.right.needsYou = function (props) {
    var open = props.cards.filter(function (c) { return !c.resolvedAt; });
    var count = open.length + props.rows.length;
    var head = '<h3>Needs you <span class="pill bad">' + count + '</span></h3>';
    var cards = open.map(function (c) { return needsCardHtml(c, props.hasKey); }).join('');
    return '<section class="needs-you">' + head + cards + props.rows.map(needsRowHtml).join('') + '</section>';
  };

`;
