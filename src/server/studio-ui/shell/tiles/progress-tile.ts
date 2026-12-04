// Pure tile renderer chunk: Studio.tiles.progress.
export const progressTileScript = String.raw`  // ─── Tile: progress (pure) ──────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  /** props = { label, done, total }. */
  Studio.tiles.progress = function (props) {
    var ratio = props.total > 0 ? props.done / props.total : 0;
    var pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
    return '<div class="progress-tile"><div class="progress-label">' + esc(props.label) + '</div>' +
      '<div class="progress-bar" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" ' +
      'aria-valuemax="100"><span style="width:' + pct + '%"></span></div>' +
      '<div class="progress-count">' + esc(props.done) + ' of ' + esc(props.total) + '</div></div>';
  };

`;
