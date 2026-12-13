// Shared page controls as a pure ES5 chunk: Studio.ui.pageHeader, button, pills, segmented, ...
export const controlsScript = String.raw`  // ─── Shared controls (pure) ─────────────────────────────────────────────────
  var UI_SIZES = { lg: ' ui-btn-lg', sm: ' ui-btn-sm' };
  var DOT_TONES = { ok: 1, run: 1, warn: 1, bad: 1, idle: 1 };

  function uiAttrs(props) {
    var out = '';
    if (props.disabled) out += ' disabled';
    if (props.label) out += ' aria-label="' + esc(props.label) + '"';
    if (props.data) out += ' data-' + esc(props.data.name) + '="' + esc(props.data.value) + '"';
    return out;
  }

  /** props = { text, variant?: primary|outline, size?: lg|sm, icon?: html, label?, data?, disabled? }. */
  Studio.ui.button = function (props) {
    var cls = 'ui-btn ui-btn-' + (props.variant === 'primary' ? 'primary' : 'outline');
    cls += UI_SIZES[props.size] || UI_SIZES.sm;
    var icon = props.icon ? '<span class="ui-btn-icon" aria-hidden="true">' + props.icon + '</span>' : '';
    return '<button type="button" class="' + cls + '"' + uiAttrs(props) + '>' + icon + esc(props.text) + '</button>';
  };

  /** props = { context?, title, sub?, actions?: html string or array of html }. */
  Studio.ui.pageHeader = function (props) {
    var actions = [].concat(props.actions || []).join('');
    var context = props.context ? '<div class="ui-head-context">' + esc(props.context) + '</div>' : '';
    var sub = props.sub ? '<p class="ui-head-sub">' + esc(props.sub) + '</p>' : '';
    return '<header class="ui-head"><div class="ui-head-text">' + context +
      '<h1 class="ui-head-title">' + esc(props.title) + '</h1>' + sub + '</div>' +
      (actions ? '<div class="ui-head-actions">' + actions + '</div>' : '') + '</header>';
  };

  function pressed(on) { return ' aria-pressed="' + (on ? 'true' : 'false') + '"'; }

  /** items = [{ id, label, count? }]; selected = the id that is on. */
  Studio.ui.pills = function (items, selected) {
    return '<div class="ui-pills">' + items.map(function (item) {
      var count = item.count == null ? '' : ' ' + esc(item.count);
      return '<button type="button" class="ui-pill" data-pill="' + esc(item.id) + '"' +
        pressed(item.id === selected) + '>' + esc(item.label) + count + '</button>';
    }).join('') + '</div>';
  };

  /** items = [{ id, label }]; selected = the id that is on; label names the group. */
  Studio.ui.segmented = function (items, selected, label) {
    return '<div class="ui-seg" role="group" aria-label="' + esc(label || '') + '">' + items.map(function (item) {
      return '<button type="button" class="ui-seg-btn" data-seg="' + esc(item.id) + '"' +
        pressed(item.id === selected) + '>' + esc(item.label) + '</button>';
    }).join('') + '</div>';
  };

  /** A state always shows its word; the dot alone never carries it. tone = ok|run|warn|bad|idle. */
  Studio.ui.stateDot = function (tone, word) {
    var safe = DOT_TONES[tone] ? tone : 'idle';
    return '<span class="state-dot state-dot-' + safe + '"><i class="state-dot-mark" aria-hidden="true"></i>' +
      esc(word) + '</span>';
  };

  /** Fold-out section: a real details element. props = { title, body: html, open? }. */
  Studio.ui.fold = function (props) {
    return '<details class="ui-fold"' + (props.open ? ' open' : '') + '><summary class="ui-fold-summary">' +
      esc(props.title) + '</summary><div class="ui-fold-body">' + props.body + '</div></details>';
  };

  /** A row of small stat tiles; items = [{ label, value, unit?, hint? }]. */
  Studio.ui.statRow = function (items) {
    return '<div class="ui-stats">' + items.map(Studio.tiles.stat).join('') + '</div>';
  };

`;
