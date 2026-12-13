// Plan layout: columns by depth, rows from the parents, links and the highlight set. Pure, no DOM.
export const flowLayoutScript = String.raw`  var FLOW = { W: 150, H: 72, STEP_X: 198, STEP_Y: 112, X0: 16, Y0: 24, TRUNK: 24, CHANNEL: 20 };

  function flowGraph(tasks) {
    var ids = {};
    tasks.forEach(function (t) { ids[t.id] = t; });
    var depsIn = function (id) {
      return ids[id].deps.filter(function (d) { return ids[d] && d !== id; });
    };
    var depth = {}, anc = {};
    function getD(id, seen) {
      if (depth[id] != null) return depth[id];
      if (seen[id]) return 0;
      seen[id] = true;
      var d = 0;
      depsIn(id).forEach(function (p) { d = Math.max(d, 1 + getD(p, seen)); });
      delete seen[id];
      depth[id] = d;
      return d;
    }
    function getA(id, seen) {
      if (anc[id]) return anc[id];
      if (seen[id]) return {};
      seen[id] = true;
      var out = {};
      depsIn(id).forEach(function (p) {
        out[p] = true;
        var up = getA(p, seen);
        Object.keys(up).forEach(function (k) { out[k] = true; });
      });
      delete seen[id];
      anc[id] = out;
      return out;
    }
    tasks.forEach(function (t) { getD(t.id, {}); getA(t.id, {}); });
    var edges = [], kids = {};
    tasks.forEach(function (t) {
      depsIn(t.id).forEach(function (d) {
        var implied = depsIn(t.id).some(function (e) { return e !== d && getA(e, {})[d]; });
        (kids[d] = kids[d] || []).push(t.id);
        // A link another path already implies is never drawn.
        if (!implied) edges.push({ from: d, to: t.id });
      });
    });
    return { depth: depth, anc: function (id) { return getA(id, {}); }, edges: edges, kids: kids,
      depsIn: depsIn };
  }

  function flowFreeRow(taken, col, from) {
    var row = from;
    while (taken[col + '|' + row]) row++;
    return row;
  }

  // Linked tasks: column = depth, row = mean of the parents' rows, bumped down to a free slot.
  function flowPlaceLinked(linked, g, slot) {
    var rowOf = {}, rows = 0;
    linked.slice().sort(function (a, b) { return g.depth[a.id] - g.depth[b.id]; }).forEach(function (t) {
      var col = g.depth[t.id];
      var parents = g.depsIn(t.id).map(function (p) { return rowOf[p]; });
      var sum = parents.reduce(function (s, r) { return s + r; }, 0);
      var want = parents.length ? Math.round(sum / parents.length) : 0;
      var row = flowFreeRow(slot, col, want);
      slot[col + '|' + row] = true;
      rowOf[t.id] = row;
      rows = Math.max(rows, row + 1);
    });
    return { rowOf: rowOf, rows: rows };
  }

  // Unconnected tasks take the first free slot going down each column, within the linked rows.
  function flowPlaceLoose(loose, g, slot, rows, cols) {
    var out = {};
    loose.forEach(function (t) {
      var spot = null;
      for (var c = 0; c < cols && !spot; c++) {
        for (var r = 0; r < rows && !spot; r++) if (!slot[c + '|' + r]) spot = { col: c, row: r };
      }
      if (!spot) spot = { col: 0, row: rows++ };
      slot[spot.col + '|' + spot.row] = true;
      out[t.id] = spot;
    });
    return { spots: out, rows: rows };
  }

  function flowPlace(tasks, g) {
    var slot = {};
    var linked = tasks.filter(function (t) { return g.depsIn(t.id).length || g.kids[t.id]; });
    var loose = tasks.filter(function (t) { return linked.indexOf(t) === -1; });
    var lp = flowPlaceLinked(linked, g, slot);
    var cols = linked.length ? Math.max.apply(null, linked.map(function (t) { return g.depth[t.id]; })) + 1 : 1;
    var lo = flowPlaceLoose(loose, g, slot, Math.max(lp.rows, 1), cols);
    var pos = {};
    linked.forEach(function (t) { pos[t.id] = { col: g.depth[t.id], row: lp.rowOf[t.id] }; });
    Object.keys(lo.spots).forEach(function (id) { pos[id] = lo.spots[id]; });
    Object.keys(pos).forEach(function (id) {
      var p = pos[id];
      p.x = FLOW.X0 + p.col * FLOW.STEP_X;
      p.y = FLOW.Y0 + p.row * FLOW.STEP_Y;
    });
    return { pos: pos, width: FLOW.X0 + (cols - 1) * FLOW.STEP_X + FLOW.W + FLOW.X0,
      height: FLOW.Y0 + (lo.rows - 1) * FLOW.STEP_Y + FLOW.H + FLOW.Y0 };
  }

  /** Everything the Flow tab draws for one milestone: dropped tasks are not drawn. */
  function flowLayout(m) {
    var tasks = m.tasks.filter(function (t) { return t.status !== 'dropped'; });
    var g = flowGraph(tasks);
    var L = flowPlace(tasks, g);
    L.tasks = tasks;
    L.edges = g.edges;
    L.kids = g.kids;
    L.anc = g.anc;
    return L;
  }

  /** The task, everything it needs and everything it unblocks, or null when it is not drawn. */
  function flowFocusSet(L, id) {
    if (!id || !L.pos[id]) return null;
    var hot = {}, down = {}, stack = [id];
    hot[id] = true;
    Object.keys(L.anc(id)).forEach(function (k) { hot[k] = true; });
    while (stack.length) {
      (L.kids[stack.pop()] || []).forEach(function (c) {
        if (down[c]) return;
        down[c] = true;
        hot[c] = true;
        stack.push(c);
      });
    }
    return hot;
  }

`;
