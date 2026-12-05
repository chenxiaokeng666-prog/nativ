// Pure tile renderer chunk: Studio.tiles.usageRing.
export const usageRingScript = String.raw`  // ─── Tile: usage ring (pure) ────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  var RING_LENGTH = 302;

  function ringText(y, size, weight, color, text) {
    return '<text x="60" y="' + y + '" text-anchor="middle" fill="' + color + '" font-size="' + size + '"' +
      (weight ? ' font-weight="' + weight + '"' : '') + ' font-family="Inter">' + text + '</text>';
  }

  /**
   * props = { used, limit, label?, resets? }. A limit that is missing or zero is not measured:
   * the ring stays empty and says so. resets is the wording after "Resets in".
   */
  Studio.tiles.usageRing = function (props) {
    var known = props.limit > 0 && props.used != null;
    var ratio = known ? props.used / props.limit : 0;
    var pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
    var dash = Math.round(pct / 100 * RING_LENGTH);
    var track = '<circle cx="60" cy="60" r="48" fill="none" stroke="var(--line)" stroke-width="12"></circle>';
    var arc = known && pct > 0 ? '<circle cx="60" cy="60" r="48" fill="none" stroke="var(--run)" ' +
      'stroke-width="12" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + RING_LENGTH + '" ' +
      'transform="rotate(-90 60 60)"></circle>' : '';
    var words = known ? pct + '% used' : 'Usage share not measured yet';
    var inner = known ? ringText(58, 24, 600, 'var(--fg)', pct + '%') +
      ringText(76, 10, 0, 'var(--fg-3)', esc(props.label || 'used')) : '';
    var svg = '<svg class="usage-ring" role="img" aria-label="' + words + '" viewBox="0 0 120 120" ' +
      'width="112" height="112">' + track + arc + inner + '</svg>';
    var note = known ? (props.resets ? 'Resets in ' + esc(props.resets) : '') : 'Usage share not measured yet';
    return svg + (note ? '<div class="ring-note">' + note + '</div>' : '');
  };

`;
