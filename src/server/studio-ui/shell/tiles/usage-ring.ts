// Pure tile renderer chunk: Studio.tiles.usageRing.
export const usageRingScript = String.raw`  // ─── Tile: usage ring (pure) ────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  /** props = { used, limit, label? }; the percentage is clamped to 0-100. */
  Studio.tiles.usageRing = function (props) {
    var ratio = props.limit > 0 ? props.used / props.limit : 0;
    var pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
    var label = props.label ? '<span class="ring-label">' + esc(props.label) + '</span>' : '';
    return '<div class="usage-ring" role="img" aria-label="' + pct + '% used" style="--pct:' + pct + '">' +
      '<span class="ring-pct">' + pct + '%</span>' + label + '</div>';
  };

`;
