// Flow tab: one tile with the dependency graph, drawn on the canvas grid with right-angle links.
export const flowPlanScript = String.raw`  // Source right edge, the source gutter, a clear channel above the target row, the target trunk.
  function flowPath(a, b) {
    var x1 = a.x + FLOW.W, y1 = a.y + FLOW.H / 2, x2 = b.x, y2 = b.y + FLOW.H / 2;
    var trunk = x2 - FLOW.TRUNK, d = 'M' + x1 + ' ' + y1;
    if (b.col - a.col > 1) d += ' H' + (x1 + FLOW.TRUNK) + ' V' + (b.y - FLOW.CHANNEL);
    if (y1 !== y2 || b.col - a.col > 1) d += ' H' + trunk + ' V' + y2;
    return d + ' H' + x2;
  }

  function flowWires(L, hot) {
    return L.edges.map(function (e) {
      var on = hot && hot[e.from] && hot[e.to];
      return '<path class="wire' + (on ? ' hot' : '') + '" marker-end="url(#fl-arrow)" data-from="' + ui.esc(e.from) +
        '" data-to="' + ui.esc(e.to) + '" d="' + flowPath(L.pos[e.from], L.pos[e.to]) + '"/>';
    }).join('');
  }

  function flowLiveStep(t) {
    if (typeof pipe === 'undefined' || !pipe.agents) return null;
    var own = (pipe.agents.agents || []).filter(function (a) { return a.taskId === t.id && a.step; })[0];
    return own ? own.step : null;
  }

  function flowState(t) {
    if (t.status === 'completed') return 'done';
    if (t.status === 'blocked') return 'blocked';
    if (t.status === 'in_progress') return t.run && t.run.status === 'verifying' ? 'checking' : 'working';
    return (t.waitingOn || []).length ? 'waiting' : 'free';
  }

  // A try count or a step is shown only when it is known.
  function flowNote(t, state) {
    if (state === 'done') return ' &#10003;';
    if (state === 'working' && flowLiveStep(t)) return ' &middot; step ' + flowLiveStep(t);
    if (state === 'checking' && t.attempt && t.maxAttempts) return ' &middot; try ' + t.attempt + '/' + t.maxAttempts;
    return '';
  }

  function flowNodeText(t, state) {
    var line = state === 'free' ? 'No blockers &middot; can run now' : ui.esc(t.title);
    return '<span><b>' + ui.esc(t.id) + '</b>' + flowNote(t, state) + '<br>' + line + '</span>';
  }

  function flowNodes(L, hot, focusId) {
    return L.tasks.map(function (t) {
      var p = L.pos[t.id], state = flowState(t);
      var cls = 'node ' + state + (hot && hot[t.id] ? ' hot' : '') + (focusId === t.id ? ' sel' : '');
      return '<button type="button" class="' + cls + '" data-act="flow-focus" data-id="' + ui.esc(t.id) +
        '" aria-pressed="' + (focusId === t.id) + '" title="' + ui.esc(t.title) +
        '" style="left:' + p.x + 'px;top:' + p.y + 'px">' + flowNodeText(t, state) + '</button>';
    }).join('');
  }

  function flowLegend() {
    var one = function (cls, word) { return '<span class="key key-' + cls + '"><i>&#9632;</i> ' + word + '</span>'; };
    return one('done', 'done') + one('working', 'working') + one('checking', 'checking') + one('waiting', 'waiting');
  }

  var FLOW_HEAD = '<marker id="fl-arrow" orient="auto" markerWidth="5" markerHeight="5" refX="2" refY="2" ' +
    'overflow="visible"><path d="M0 0 L4 2 L0 4 Z" class="arrow"/></marker>';

  function flowPlan(m, focusId) {
    var L = flowLayout(m);
    var hot = flowFocusSet(L, focusId);
    return '<section class="fl-panel" aria-label="Task flow" data-mode="plan"><div class="fl-top">' +
      '<h2>What has to finish before what</h2>' + flowLegend() + '</div>' +
      '<div class="canvas' + (hot ? ' focus' : '') + '" style="width:' + L.width + 'px;height:' + L.height + 'px">' +
      '<svg class="wires" width="' + L.width + '" height="' + L.height + '" aria-hidden="true"><defs>' + FLOW_HEAD +
      '</defs>' + flowWires(L, hot) + '</svg>' + flowNodes(L, hot, hot ? focusId : null) + '</div>' +
      '<div class="fl-foot">An arrow means "must finish first". Tasks with no arrows into them can run in parallel.' +
      '</div></section>';
  }

`;
