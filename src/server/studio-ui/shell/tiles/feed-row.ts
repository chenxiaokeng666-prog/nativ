// Pure tile renderer chunk: Studio.tiles.feedRow.
export const feedRowScript = String.raw`  // ─── Tile: feed row (pure) ──────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  /** props = { title, detail?, time?, kind? }; kind (ok, warn, run, bad) colors the 8px dot. */
  Studio.tiles.feedRow = function (props) {
    var kind = props.kind ? ' feed-' + esc(props.kind) : '';
    var detail = props.detail ? '<span class="feed-detail">' + esc(props.detail) + '</span>' : '';
    var time = props.time ? '<time class="feed-time">' + esc(props.time) + '</time>' : '';
    return '<div class="feed-row' + kind + '"><span class="feed-dot"></span><span class="feed-title">' +
      esc(props.title) + '</span>' + detail + time + '</div>';
  };

`;
