// Scorecard page client script: tables, marks, notes and the task drawer.
export const scorecardScript = String.raw`  var esc = Studio.ui.esc;
  var DASH = '-';
  var FEW_NOTE = 'Fewer than 10 tasks, read with care';
  var REFRESH_MS = 2000;
  var sc = { by: 'both', milestone: '', since: '', data: null, error: null, loaded: false,
    drawer: null, lastFetch: 0, timer: null, inFetch: false };

  function paint() {
    sc.own = true;
    Studio.repaint('scorecard');
  }

  function num(n) { return n == null ? DASH : Number(n).toLocaleString('en-US'); }

  function query() {
    var q = ['by=' + encodeURIComponent(sc.by)];
    if (sc.milestone) q.push('milestone=' + encodeURIComponent(sc.milestone));
    if (sc.since) q.push('since=' + encodeURIComponent(sc.since));
    return q.join('&');
  }

  function load() {
    sc.inFetch = true;
    sc.lastFetch = Date.now();
    Studio.api('/api/pipeline/scorecard?' + query()).then(function (body) {
      sc.data = body.scorecard || null;
      sc.error = null;
    }, function (e) {
      sc.error = e.message || 'Request failed';
    }).then(function () {
      sc.loaded = true;
      sc.inFetch = false;
      paint();
    });
  }

  // At most one refetch per 2 s, however many activity changes arrive.
  function scheduleRefresh() {
    if (sc.inFetch || sc.timer) return;
    var wait = Math.max(0, REFRESH_MS - (Date.now() - sc.lastFetch));
    sc.timer = setTimeout(function () { sc.timer = null; load(); }, wait);
  }

  function pctOf(ft) {
    return ft.percent == null ? '' : ' (' + Math.round(ft.percent) + '%)';
  }

  function ruleTitle(v) {
    var rules = Object.keys(v.byRule || {}).map(function (k) { return k + ' ' + v.byRule[k]; });
    return rules.length ? rules.join(', ') : 'none';
  }

  function decisionsText(d) {
    if (!d || (!d.made && !d.undone)) return DASH;
    return d.made + (d.undone ? ', ' + d.undone + ' undone' : '');
  }

  // An absent key means not grouped by it; null means not recorded.
  function modelLabel(m) {
    if (m === undefined) return '';
    return m === null ? 'model not recorded' : m;
  }

  function roleLabel(r) {
    if (r === undefined) return '';
    return r === null ? 'role not recorded' : r;
  }

  function groupLabel(g) {
    var parts = [];
    if (roleLabel(g.key.role)) parts.push(roleLabel(g.key.role));
    if (modelLabel(g.key.model)) parts.push(modelLabel(g.key.model));
    return parts.join(' / ') || 'unknown';
  }

  function findingsOf(g) { return g.findings || { high: 0, medium: 0, low: 0 }; }

  // One line of counts for a group; reused by other pages.
  function summaryLine(g) {
    var f = findingsOf(g);
    var label = roleLabel(g.key.role) ? roleLabel(g.key.role) + ': ' : '';
    return label + g.firstTry.passed + ' of ' + g.firstTry.of + ' first try' + pctOf(g.firstTry) +
      ', ' + g.gate + ' gate, ' + g.flake + ' flake, ' + g.violations.tasksWithAny +
      ' with violations, ' + (f.high + f.medium + f.low) + ' findings, ' + g.fixes + ' fixes';
  }
  Studio.scorecardSummary = summaryLine;
  Studio.scorecardGroupLabel = groupLabel;

  function head() {
    return '<div class="page-head"><div><h1>Scorecard</h1>' +
      '<p>How each kind of agent does here, as counts. Nothing is ranked.</p></div></div>';
  }

  function chip(by, text) {
    return '<button type="button" class="sc-chip" data-act="sc-by" data-by="' + by +
      '" aria-pressed="' + (sc.by === by) + '">' + text + '</button>';
  }

  function milestoneSelect(ctx) {
    var list = (ctx.model && ctx.model.milestones) || [];
    var opts = ['<option value="">All milestones</option>'].concat(list.map(function (m) {
      return '<option value="' + esc(m.id) + '"' + (m.id === sc.milestone ? ' selected' : '') + '>' +
        esc(m.id) + '</option>';
    }));
    return '<select class="sel" data-sc="milestone" aria-label="Milestone">' + opts.join('') + '</select>';
  }

  function controls(ctx) {
    return '<div class="sc-controls">' + chip('role', 'By role') + chip('model', 'By model') +
      chip('both', 'Both') + milestoneSelect(ctx) +
      '<input class="sc-date" type="date" data-sc="since" aria-label="Since" value="' +
      esc(sc.since) + '"></div>';
  }

  function row(g, i) {
    var few = g.fewTasks ? '<span class="sc-few" title="' + FEW_NOTE + '">few tasks</span>' : '';
    var f = findingsOf(g);
    var shape = g.shapePer100Lines == null ? DASH : g.shapePer100Lines.toFixed(1);
    return '<tr><td><button type="button" class="sc-group mono" data-act="sc-group" data-i="' + i +
      '">' + esc(groupLabel(g)) + '</button>' + few + '</td>' +
      '<td class="mono r">' + g.tasks + '</td>' +
      '<td class="mono r">' + g.firstTry.passed + ' of ' + g.firstTry.of + pctOf(g.firstTry) + '</td>' +
      '<td class="mono r">' + g.gate + '</td><td class="mono r">' + g.flake + '</td>' +
      '<td class="mono r">' + g.noCheck + '</td>' +
      '<td class="mono r" title="' + esc(ruleTitle(g.violations)) + '">' +
      g.violations.tasksWithAny + '</td>' +
      '<td class="mono r">' + num(g.tokens.fresh) + ' / ' + num(g.tokens.cacheRead) + '</td>' +
      '<td class="mono r">' + f.high + '/' + f.medium + '/' + f.low + '</td>' +
      '<td class="mono r">' + g.fixes + '</td><td class="mono r">' + shape + '</td>' +
      '<td class="mono r">' + decisionsText(g.decisions) + '</td></tr>';
  }

  function table(groups) {
    var cols = ['Group', 'Tasks', 'First try', 'Gate', 'Flake', 'No check', 'Violations',
      'Fresh / cache tokens', 'Findings H/M/L', 'Fixes', 'Shape per 100 lines', 'Decisions'];
    var th = cols.map(function (c, i) {
      return '<th scope="col"' + (i ? ' class="r"' : '') + '>' + c + '</th>';
    }).join('');
    var sorted = groups.slice().sort(function (a, b) { return b.tasks - a.tasks; });
    sc.sorted = sorted;
    return '<div class="sc-table"><table><thead><tr>' + th + '</tr></thead><tbody>' +
      sorted.map(row).join('') + '</tbody></table></div>';
  }

  var NOT_RECORDED_NOTE = '"Not recorded" is work finished before nativ logged who did it. ' +
    'It never counts toward a model.';

  // Muted row under the table; no row when the bucket is empty.
  function notRecordedRow(data) {
    var nr = data.notRecorded;
    if (!nr || !nr.count) return '';
    return '<p class="sc-not-recorded" style="opacity:.7"><b>Not recorded</b> <span class="mono">' +
      nr.count + '</span> ' + esc(NOT_RECORDED_NOTE) + '</p>';
  }

  function below(data) {
    var days = data.limits.hitsByDay.map(function (d) {
      return esc(d.day) + ': ' + d.hits + (d.hits === 1 ? ' hit' : ' hits');
    });
    var before = data.limits.tokensBeforeHit.map(function (h) {
      return esc(Studio.fmt.full(Date.parse(h.at))) + ': ' + num(h.fresh) + ' fresh tokens';
    });
    var none = '<p>None recorded.</p>';
    return '<div class="sc-rows"><p>Unattributed violations <b class="mono">' +
      data.unattributedViolations + '</b></p><h2>Limits</h2>' +
      (days.length ? '<p>Hits per day: ' + days.join('; ') + '</p>' : none) +
      (before.length ? '<p>Tokens before each hit: ' + before.join('; ') + '</p>' : '') +
      (data.notMeasured.length ? '<p>Not measured: ' + data.notMeasured.map(esc).join(', ') + '.</p>' : '') +
      '</div>';
  }

  function body(ctx) {
    if (!sc.loaded) return Studio.ui.skeleton();
    if (sc.error && !sc.data) {
      return '<div class="sc-error" role="alert"><span>Could not load the scorecard: ' + esc(sc.error) +
        '</span><button type="button" class="btn" data-act="sc-retry">Retry</button></div>';
    }
    var stale = sc.error ? '<p class="notice" role="status">Showing the last data. Refresh failed: ' +
      esc(sc.error) + '</p>' : '';
    var nr = notRecordedRow(sc.data);
    if (!sc.data.groups.length) {
      return stale + '<p class="sc-empty">No checked tasks yet</p>' + nr + below(sc.data);
    }
    return stale + table(sc.data.groups) + nr + below(sc.data);
  }

  function attemptRow(a) {
    return '<div class="sc-attempt"><span>' + esc(Studio.fmt.full(Date.parse(a.at))) + '</span>' +
      '<span class="' + (a.pass ? 'sc-pass' : 'sc-fail') + '">' + (a.pass ? 'pass' : 'fail') + '</span>' +
      '<span class="mono">' + esc(a['class']) + '</span></div>';
  }

  function countsText(map) {
    var keys = Object.keys(map || {}).filter(function (k) { return map[k] > 0; });
    return keys.length ? keys.map(function (k) { return esc(k) + ' ' + map[k]; }).join(', ') : 'none';
  }

  function findingsText(map) {
    var kinds = Object.keys(map || {});
    if (!kinds.length) return 'none';
    return kinds.map(function (k) {
      var f = map[k];
      return esc(k) + ' ' + f.high + '/' + f.medium + '/' + f.low;
    }).join(', ');
  }

  function taskView(d) {
    if (d.error) return '<p class="sc-fail">' + esc(d.error) + '</p>';
    if (!d.task) return '<p>Loading</p>';
    var t = d.task;
    var doer = [t.doer.role, t.doer.model, t.doer.lane].filter(Boolean).map(esc).join(' / ') || 'unknown';
    return '<dl class="kv"><dt>Doer</dt><dd class="mono">' + doer + '</dd>' +
      '<dt>Violations</dt><dd>' + countsText(t.violations) + '</dd>' +
      '<dt>Findings H/M/L</dt><dd>' + findingsText(t.findings) + '</dd></dl>' +
      '<h3>Attempts (' + t.attempts.length + ')</h3><div class="sc-list">' +
      (t.attempts.length ? t.attempts.map(attemptRow).join('') : '<p>No attempts recorded.</p>') + '</div>';
  }

  function agentOf(t) { return String(t.agent || '').replace(/-agent$/, ''); }

  function groupView(ctx, g) {
    var tasks = ((ctx.model && ctx.model.tasks) || []).filter(function (t) {
      return g.key.role && agentOf(t) === g.key.role && t.status === 'completed';
    });
    if (g.key.role === undefined) return '<p>Tasks of a model are listed under By role.</p>';
    if (!tasks.length) return '<p>No checked tasks for this role.</p>';
    return '<div class="sc-list">' + tasks.map(function (t) {
      return '<button type="button" class="chip mono" data-act="sc-task" data-id="' + esc(t.id) + '">' +
        esc(t.id) + '</button>';
    }).join('') + '</div>';
  }

  function drawer(ctx) {
    var d = sc.drawer;
    if (!d) return '';
    var inner = d.kind === 'task' ? taskView(d) : groupView(ctx, d.group);
    var title = d.kind === 'task' ? d.id : groupLabel(d.group);
    return '<div class="scrim" data-act="sc-close"></div><aside class="drawer sc-drawer" role="dialog" ' +
      'aria-label="' + esc(title) + '"><div class="drawer-head"><h3 class="mono">' + esc(title) +
      '</h3><button type="button" class="btn close" data-act="sc-close" aria-label="Close">Close</button>' +
      '</div><div class="drawer-body">' + inner + '</div></aside>';
  }

  function render(ctx) {
    // Activity events repaint the page; our own repaints must not trigger a refetch.
    var own = sc.own;
    sc.own = false;
    if (!sc.loaded && !sc.inFetch) load();
    else if (!own) scheduleRefresh();
    return head() + controls(ctx) + body(ctx) + drawer(ctx);
  }

  function openTask(id) {
    var d = { kind: 'task', id: id, task: null, error: null };
    sc.drawer = d;
    paint();
    Studio.api('/api/pipeline/scorecard/task?id=' + encodeURIComponent(id)).then(function (b) {
      d.task = b.task;
    }, function (e) {
      d.error = e.message || 'Request failed';
    }).then(function () { paint(); });
  }

  function reset() {
    sc.loaded = false;
    sc.data = null;
    paint();
  }

  var panel = typeof document !== 'undefined' ? document.getElementById('panel-scorecard') : null;
  if (panel) {
    panel.addEventListener('change', function (e) {
      var which = e.target.getAttribute && e.target.getAttribute('data-sc');
      if (!which) return;
      sc[which] = e.target.value;
      reset();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !sc.drawer) return;
      sc.drawer = null;
      paint();
    });
  }

  Studio.registerPage('scorecard', {
    deps: ['activity'],
    render: render,
    actions: {
      'sc-by': function (el) { sc.by = el.getAttribute('data-by'); reset(); },
      'sc-retry': function () { reset(); },
      'sc-group': function (el) {
        sc.drawer = { kind: 'group', group: sc.sorted[Number(el.getAttribute('data-i'))] };
        paint();
      },
      'sc-task': function (el) { openTask(el.getAttribute('data-id')); },
      'sc-close': function () { sc.drawer = null; paint(); }
    }
  });
`;
