// Pure tile renderer chunk: Studio.tiles.frame.
export const tileFrameScript = String.raw`  // ─── Tile: frame (pure) ─────────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  function tileStateBody(props) {
    if (props.state === 'loading') return '<div class="skel"></div><div class="skel"></div>';
    if (props.state === 'empty') {
      var empty = props.emptyText == null ? 'Nothing here yet.' : props.emptyText;
      return '<p class="tile-empty">' + esc(empty) + '</p>';
    }
    if (props.state === 'error') {
      var text = esc(props.errorText == null ? 'This tile could not load.' : props.errorText);
      return '<p class="tile-error">' + text + '</p><button class="tile-retry" data-act="retry">Retry</button>';
    }
    return dropTitleLabel(props.body || '', props.title);
  }

  // A stat label that repeats the tile title is dropped, so the title shows once.
  function dropTitleLabel(body, title) {
    return body.split('<div class="stat-label">' + esc(title) + '</div>').join('');
  }

  /**
   * props = { title, state: ready|loading|empty|error, body?, emptyText?, errorText?, size? }.
   * A tile's state never affects its siblings.
   */
  Studio.tiles.frame = function (props) {
    var size = props.size ? ' ' + props.size : '';
    return '<section class="tile' + size + '" data-state="' + props.state + '"><h3>' + esc(props.title) +
      '</h3>' + tileStateBody(props) + '</section>';
  };

`;
