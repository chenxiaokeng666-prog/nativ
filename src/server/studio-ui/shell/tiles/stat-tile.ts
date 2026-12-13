// Pure tile renderer chunk: Studio.tiles.stat and Studio.tiles.formatPrice.
export const statTileScript = String.raw`  // ─── Tile: stat (pure) ──────────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  /** Money is never shown as $0 when the price is unknown. */
  Studio.tiles.formatPrice = function (value) {
    if (value == null || isNaN(value)) return 'price unknown';
    return '$' + value.toFixed(2);
  };

  /** props = { label, value, unit?, hint? }; CSS order shows the value first, as in the canvas. */
  Studio.tiles.stat = function (props) {
    var empty = props.value == null || props.value === '';
    var value = empty ? '-' : esc(props.value) + (props.unit ? esc(props.unit) : '');
    var hint = props.hint ? '<div class="stat-hint">' + esc(props.hint) + '</div>' : '';
    return '<div class="stat-tile"><div class="stat-label">' + esc(props.label) + '</div>' +
      '<div class="stat-value">' + value + '</div>' + hint + '</div>';
  };

`;
