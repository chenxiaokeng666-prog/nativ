// Mission Control tiles for the Home page. Each tile loads on its own so one failure stays local.
export const bentoScript = String.raw`  var DEFAULT_TILES = ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed'];
  var TILE_TITLES = { agents: 'Live agents', usage: 'Usage window', first: 'Passed first try',
    milestone: 'Milestone', spend: 'Spend this week', mix: 'Model mix today', feed: 'Just happened',
    worktrees: 'Worktrees' };
  var TILE_SIZE = { agents: 'span2 row2', feed: 'span2' };
  var TILE_ROUTES = { layout: '/api/pipeline/studio/home', agents: '/api/pipeline/agents',
    summary: '/api/pipeline/benchmarks/summary', usage: '/api/pipeline/usage',
    stats: '/api/pipeline/studio/home/stats' };
  var bento = { data: {}, errors: {}, busy: '' };

  function loadPart(part) {
    if (typeof api !== 'function') return Promise.resolve();
    return api(TILE_ROUTES[part]).then(function (body) {
      bento.data[part] = body;
      bento.errors[part] = null;
    }, function (e) {
      bento.errors[part] = e.message || 'Request failed';
    });
  }

  function loadBento() {
    var parts = Object.keys(TILE_ROUTES);
    return Promise.all(parts.map(loadPart)).then(function () { Studio.repaint('home'); });
  }

  function visibleTiles() {
    var layout = bento.data.layout;
    if (layout && Array.isArray(layout.tiles)) return layout.tiles;
    return DEFAULT_TILES; // nativ-allow-fallback: the saved layout could not load
  }

  // The shared frame has no tile id, so the page adds it for lookups.
  function frame(id, part, props) {
    props.title = TILE_TITLES[id];
    props.size = TILE_SIZE[id];
    if (part && bento.errors[part]) {
      props.state = 'error';
      props.errorText = bento.errors[part];
    } else if (part && !bento.data[part]) {
      props.state = 'loading';
    }
    return Studio.tiles.frame(props).replace('<section ', '<section data-tile="' + id + '" ');
  }

  function agentName(a) {
    var role = a.role.charAt(0).toUpperCase() + a.role.slice(1);
    return a.taskId ? role + ' · ' + a.taskId : role;
  }

  function agentRow(a) {
    var step = a.step ? ' · step ' + a.step : '';
    return Studio.tiles.agentRow({ name: agentName(a), provider: a.provider,
      model: a.model || 'model not set', effort: a.effort, status: a.doing + step });
  }

  function liveAgents(a) {
    return a.agents.filter(function (x) { return x.state !== 'idle'; });
  }

  function agentsTile() {
    var data = bento.data.agents;
    var live = data ? liveAgents(data) : [];
    if (data && !live.length) {
      return frame('agents', 'agents', { state: 'empty', emptyText: 'No agents running. Run queue to start.' });
    }
    return frame('agents', 'agents', { state: 'ready', body: live.map(agentRow).join('') });
  }

  function resetsIn(iso) {
    var ms = Date.parse(iso) - Studio.now();
    if (!(ms > 0)) return '';
    return 'Resets in ' + Studio.fmt.dur(ms);
  }

  function usageTile() {
    var u = bento.data.usage && bento.data.usage.usage;
    if (u && typeof u.share !== 'number') {
      return frame('usage', 'usage', { state: 'empty', emptyText: 'Usage share not measured yet' });
    }
    var at = bento.data.usage && bento.data.usage.resetsAt;
    var label = at ? resetsIn(at) : '';
    var body = u ? Studio.tiles.usageRing({ used: u.share, limit: 1, label: label }) : '';
    return frame('usage', 'usage', { state: 'ready', body: body });
  }

  function summaryMeasure(re) {
    var list = (bento.data.summary && bento.data.summary.measures) || [];
    return list.filter(function (m) { return re.test(m.id); })[0] || null;
  }

  function firstTile() {
    var m = summaryMeasure(/first/i);
    var known = !bento.data.summary || (m && m.value !== null && m.value !== undefined);
    if (!known) return frame('first', 'summary', { state: 'empty', emptyText: 'No checked tasks yet.' });
    var last = m && m.last !== null && m.last !== undefined ? 'Last milestone ' + m.last : '';
    var body = m ? Studio.tiles.stat({ label: 'Passed first try', value: m.value, hint: last }) : '';
    return frame('first', 'summary', { state: 'ready', body: body });
  }

  function milestoneTile(model) {
    var m = model.milestones.filter(function (x) { return x.id === model.activeMilestoneId; })[0];
    if (!m) return frame('milestone', null, { state: 'empty', emptyText: 'No milestone is active.' });
    var pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
    var running = model.running.length;
    var waiting = Math.max(0, m.total - m.done - running);
    var hint = m.done + ' done · ' + running + ' running · ' + waiting + ' waiting';
    var body = Studio.tiles.stat({ label: m.id + ' ' + m.name, value: pct + '%', hint: hint }) +
      Studio.tiles.progress({ label: 'Progress', done: m.done, total: m.total });
    return frame('milestone', null, { state: 'ready', body: body });
  }

  function spendTile() {
    var s = bento.data.stats && bento.data.stats.spend;
    var hint = '';
    if (s && s.highestDay) hint = 'Highest day ' + s.highestDay.day + ' ' + Studio.tiles.formatPrice(s.highestDay.usd);
    var body = s ? Studio.tiles.stat({ label: 'Spend', value: Studio.tiles.formatPrice(s.weekUsd), hint: hint }) : '';
    return frame('spend', 'stats', { state: 'ready', body: body });
  }

  function mixRow(p) {
    return Studio.tiles.stat({ label: p.provider, value: Math.round(p.share * 100) + '%' });
  }

  function mixTile() {
    var mix = bento.data.stats && bento.data.stats.mix;
    if (mix && !mix.providers.length) {
      return frame('mix', 'stats', { state: 'empty', emptyText: 'No steps yet today.' });
    }
    return frame('mix', 'stats', { state: 'ready', body: mix ? mix.providers.map(mixRow).join('') : '' });
  }

  function feedRow(e) {
    return Studio.tiles.feedRow({ title: e.task.title, detail: activityState(e.task), time: Studio.fmt.ago(e.at) });
  }

  function feedTile(model) {
    var list = activityEvents(model);
    if (!list.length) return frame('feed', null, { state: 'empty', emptyText: 'Nothing has happened yet.' });
    return frame('feed', null, { state: 'ready', body: list.map(feedRow).join('') });
  }

  function worktreesTile() {
    var list = typeof pipe !== 'undefined' && Array.isArray(pipe.worktrees) ? pipe.worktrees : [];
    if (!list.length) return frame('worktrees', null, { state: 'empty', emptyText: 'No worktrees.' });
    var body = Studio.tiles.stat({ label: 'Worktrees', value: String(list.length) });
    return frame('worktrees', null, { state: 'ready', body: body });
  }

  function renderTile(id, model) {
    var tiles = { agents: agentsTile, usage: usageTile, first: firstTile, spend: spendTile, mix: mixTile,
      milestone: function () { return milestoneTile(model); }, feed: function () { return feedTile(model); },
      worktrees: worktreesTile };
    if (!tiles[id]) return '';
    // A throwing tile must not blank the others.
    try { return tiles[id](); } catch (e) { return frame(id, null, { state: 'error' }); }
  }

  function bentoGrid(model) {
    var cells = visibleTiles().map(function (id) { return renderTile(id, model); });
    return '<div class="bento-grid">' + cells.join('') + '</div>';
  }

  function queueBtn(act, text, busyText, cls) {
    var busy = bento.busy === act;
    return '<button type="button" class="btn ' + cls + '" data-act="' + act + '"' + (busy ? ' disabled' : '') +
      '>' + esc(busy ? busyText : text) + '</button>';
  }

  function bentoHead() {
    var acts = '';
    if (hasKey()) {
      acts = '<div class="head-actions">' + queueBtn('home-pause', 'Pause all after step', 'Pausing...', 'outline') +
        queueBtn('home-run', 'Run queue', 'Starting...', 'primary') + '</div>';
    }
    return '<div class="page-head"><h1>Mission Control</h1>' + acts + '</div>';
  }

  // Where a header button posts: pause stops after the step, Run resumes an owner pause.
  function queueRequest(act) {
    if (act === 'home-pause') return { url: '/api/pipeline/queue/pause', body: { afterStep: true } };
    var paused = typeof pipe !== 'undefined' && !!pipe.queue && pipe.queue.state === 'paused_owner';
    if (paused) return { url: '/api/pipeline/queue/pause', body: { resume: true } };
    return { url: '/api/pipeline/queue/start', body: {} };
  }

  function queueCall(act) {
    return function () {
      var req = queueRequest(act);
      bento.busy = act;
      Studio.repaint('home');
      return postJson(req.url, req.body).then(null, function (e) { toast(e.message); }).then(function () {
        bento.busy = '';
        Studio.repaint('home');
      });
    };
  }

  function retryTile() { return loadBento(); }
`;
