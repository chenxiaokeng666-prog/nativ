// Pure tile renderer chunk: Studio.tiles.agentRow.
export const agentRowScript = String.raw`  // ─── Tile: agent row (pure) ─────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  /** props = { name, provider, model, effort?, status? }. */
  Studio.tiles.agentRow = function (props) {
    var parts = [props.provider, props.model];
    if (props.effort) parts.push(props.effort);
    var chip = parts.map(esc).join(' · ');
    var status = props.status ? '<span class="agent-status">' + esc(props.status) + '</span>' : '';
    return '<div class="agent-row"><span class="agent-name">' + esc(props.name) + '</span>' +
      '<span class="chip prov-' + esc(props.provider) + '">' + chip + '</span>' + status + '</div>';
  };

`;
