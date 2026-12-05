// Pure tile renderer chunk: Studio.tiles.agentRow.
export const agentRowScript = String.raw`  // ─── Tile: agent row (pure) ─────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  function agentChip(props) {
    var parts = [props.provider, props.model, props.effort].filter(Boolean);
    if (!parts.length) return '<span class="chip">model not recorded</span>';
    return '<span class="chip prov-' + esc(props.provider) + '">' + parts.map(esc).join(' · ') + '</span>';
  }

  /** bar: a number 0-100 fills the bar; 'unknown' shows the moving stripe, still when paused. */
  function agentBar(props) {
    if (props.bar == null) return '';
    if (props.bar === 'unknown') {
      var paused = props.paused ? ' paused' : '';
      return '<div class="agent-bar unknown' + paused + '"><span></span></div>';
    }
    var pct = Math.round(Math.min(100, Math.max(0, Number(props.bar))));
    return '<div class="agent-bar"><span style="width:' + pct + '%"></span></div>';
  }

  function agentAvatar(props) {
    if (!props.initial) return '';
    var tint = props.tint || { color: 'var(--fg-3)', bg: 'var(--surface)' };
    return '<span class="agent-avatar" style="background:' + tint.bg + ';color:' + tint.color + '">' +
      esc(props.initial) + '</span>';
  }

  /**
   * props = { name, provider, model, effort?, status?, initial?, tint?, task?, doing?, bar?, paused? }.
   * Only the props given draw their part, so a row without a task shows its name.
   */
  Studio.tiles.agentRow = function (props) {
    var task = props.task ? ' <span class="agent-task">· ' + esc(props.task) + '</span>' : '';
    var doing = props.doing ? '<div class="agent-doing">' + esc(props.doing) + '</div>' : '';
    var status = props.status ? '<span class="agent-status">' + esc(props.status) + '</span>' : '';
    return '<div class="agent-row">' + agentAvatar(props) + '<div class="agent-main">' +
      '<div class="agent-head"><span class="agent-name">' + esc(props.name) + '</span>' + task + '</div>' +
      doing + agentChip(props) + agentBar(props) + '</div>' + status + '</div>';
  };

`;
