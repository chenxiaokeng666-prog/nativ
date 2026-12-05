// Mission Control tiles for the Home page. Each tile loads on its own so one failure stays local.
export const bentoScript = String.raw`  var DEFAULT_TILES = ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed'];
  var TILE_TITLES = { agents: 'Live agents', usage: 'Usage window', first: 'Passed first try',
    milestone: 'Milestone', spend: 'Spend this week', mix: 'Model mix today', feed: 'Just happened',
    worktrees: 'Worktrees' };
  var TILE_SIZE = { agents: 'span2 row2', mix: 'span2', feed: 'span2' };
  var TILE_ROUTES = { layout: '/api/pipeline/studio/home', agents: '/api/pipeline/agents',
    summary: '/api/pipeline/benchmarks/summary', usage: '/api/pipeline/usage',
    stats: '/api/pipeline/studio/home/stats' };
  var bento = { data: {}, errors: {}, busy: '', menu: false };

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
    props.title = props.title || TILE_TITLES[id];
    props.size = TILE_SIZE[id];
    if (part && bento.errors[part]) {
      props.state = 'error';
      props.errorText = bento.errors[part];
    } else if (part && !bento.data[part]) {
      props.state = 'loading';
    }
    return Studio.tiles.frame(props).replace('<section ', '<section data-tile="' + id + '" ');
  }

  // Chip words as the canvas writes them: family, model without its vendor prefix, short effort.
  function chipParts(a) {
    if (!a.provider && !a.model) return { provider: null, model: null, effort: null };
    var family = Studio.names.provider(a.provider || a.model).toLowerCase();
    var effort = Studio.names.effort(a.effort).replace(/^effort /, '');
    return { provider: family === Studio.names.unknown ? null : family,
      model: a.model ? Studio.names.model(a.model).replace(/^gemini-/, '') : null,
      effort: effort === Studio.names.unknown ? null : effort };
  }

  function doingLine(a) {
    var base = a.doing || Studio.names.roleJob(a.role);
    return a.state === 'working' && a.step ? base + ' · step ' + a.step : base;
  }

  function agentRow(a) {
    var chip = chipParts(a);
    return Studio.tiles.agentRow({ name: Studio.names.role(a.role), task: a.taskId,
      initial: Studio.names.avatar(a.role), tint: Studio.names.tint(a.provider || a.model),
      doing: doingLine(a), provider: chip.provider, model: chip.model, effort: chip.effort,
      bar: 'unknown', paused: a.state === 'paused' });
  }

  function allAgentsLink() {
    return '<a class="tile-link" href="#agents" data-act="home-agents">All agents →</a>';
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
    var body = allAgentsLink() + '<div class="tile-list">' + live.map(agentRow).join('') + '</div>';
    return frame('agents', 'agents', { state: 'ready', body: body });
  }

  function resetsIn(iso) {
    var ms = Date.parse(iso) - Studio.now();
    if (!(ms > 0)) return '';
    return Studio.fmt.dur(ms);
  }

  function usageTile() {
    var u = bento.data.usage && bento.data.usage.usage;
    if (u && typeof u.share !== 'number') {
      return frame('usage', 'usage', { state: 'empty', emptyText: 'Usage share not measured yet' });
    }
    var at = bento.data.usage && bento.data.usage.resetsAt;
    var resets = at ? resetsIn(at) : '';
    var body = u ? Studio.tiles.usageRing({ used: u.share, limit: 1, resets: resets }) : '';
    return frame('usage', 'usage', { state: 'ready', body: body });
  }

  function summaryMeasure(re) {
    var list = (bento.data.summary && bento.data.summary.measures) || [];
    return list.filter(function (m) { return re.test(m.id); })[0] || null;
  }

  function notEnough(m) {
    if (!m || typeof m.checked !== 'number') return 'Not enough data';
    return 'Not enough data: ' + m.checked + ' of ' + m.needed + ' checked tasks';
  }

  function firstTile() {
    var m = summaryMeasure(/first/i);
    var known = !bento.data.summary || (m && m.value !== null && m.value !== undefined);
    if (!known) return frame('first', 'summary', { state: 'empty', emptyText: notEnough(m) });
    var body = m ? firstBody(m) : '';
    return frame('first', 'summary', { state: 'ready', body: body });
  }

  function shownRate(v) { return typeof v === 'number' ? Studio.fmt.pct(v) : v; }

  // "Up from 81% last milestone"; warn color when the rate went down.
  function firstDelta(m) {
    if (typeof m.last !== 'number' || typeof m.value !== 'number') return '';
    var word = m.value >= m.last ? 'Up from ' : 'Down from ';
    var cls = m.value >= m.last ? 'delta-ok' : 'delta-warn';
    return '<div class="stat-delta ' + cls + '">' + word + Studio.fmt.pct(m.last) + ' last milestone</div>';
  }

  function firstBody(m) {
    var trend = (bento.data.summary && bento.data.summary.trend) || [];
    var values = trend.map(function (p) { return p.rate; });
    var value = '<div class="stat-tile"><div class="stat-value" data-fact="first-try">' +
      esc(shownRate(m.value)) + '</div></div>';
    return value + firstDelta(m) + Studio.tiles.sparkline({ values: values,
      label: 'First-try pass rate over the last ' + values.length + ' milestones' });
  }

  function milestoneTile(model) {
    var m = Studio.activeMilestone(model);
    if (!m) return frame('milestone', null, { state: 'empty', emptyText: 'No milestone is active.' });
    var pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
    var running = model.running.length;
    var waiting = Math.max(0, m.total - m.done - running);
    var parts = [{ count: m.done, kind: 'done', label: 'done' }, { count: running, kind: 'run', label: 'running' },
      { count: waiting, kind: 'wait', label: 'waiting' }];
    var value = '<div class="stat-tile"><div class="stat-value" data-fact="milestone">' + pct + '%</div></div>';
    var title = 'Milestone ' + m.id;
    return frame('milestone', null, { title: title, state: 'ready', body: value + Studio.tiles.segments({ parts: parts }) });
  }

  function dayWord(d) {
    return { name: Studio.fmt.weekday(d.day), value: typeof d.usd === 'number' ? d.usd : null };
  }

  // The total shares one line with the highest-day note, as in the canvas.
  function spendBody(s) {
    var total = Studio.tiles.formatPrice(s.weekUsd);
    var html = Studio.tiles.dayBars({ days: (s.days || []).map(dayWord) });
    if (html.indexOf('chart-high">') < 0) return html + '<div class="chart-note">' + esc(total) + '</div>';
    return html.replace('chart-high">', 'chart-high">' + esc(total) + ' · ');
  }

  function spendTile() {
    var s = bento.data.stats && bento.data.stats.spend;
    return frame('spend', 'stats', { state: 'ready', body: s ? spendBody(s) : '' });
  }

  function mixParts(mix) {
    return mix.providers.map(function (p) {
      return { label: Studio.names.provider(p.provider), value: p.steps,
        color: Studio.names.tint(p.provider).color };
    });
  }

  function mixTile() {
    var mix = bento.data.stats && bento.data.stats.mix;
    if (mix && !mix.providers.length) {
      var text = mix.notRecorded > 0 ? mix.notRecorded + ' steps today, provider not recorded.' : 'No steps yet today.';
      return frame('mix', 'stats', { state: 'empty', emptyText: text });
    }
    var html = mix ? Studio.tiles.mixBar({ parts: mixParts(mix) }).replace('%</li>', '% of steps</li>') : '';
    return frame('mix', 'stats', { state: 'ready', body: html });
  }

  var FEED_CAP = 4;
  var DECISION_KIND = { escalation: 'Escalation', 'plan-change': 'Plan change', plan_change: 'Plan change',
    planChange: 'Plan change', lesson: 'Lesson', style: 'Style rule' };

  function verifySentence(e) {
    var id = e.task && e.task.id;
    if (!id || e.data.skipped) return null;
    if (e.data.pass) return { text: id + ' passed its check', kind: 'ok' };
    var word = e.data.cause === 'timeout' ? ' check timed out' : ' check failed';
    return { text: id + word, kind: 'warn' };
  }

  function taskSentence(e) {
    var id = e.task && e.task.id;
    if (!id) return null;
    if (e.data.action === 'block') return { text: id + ' is blocked', kind: 'bad' };
    if (e.data.action === 'escalate') return { text: id + ' was escalated', kind: 'bad' };
    return null;
  }

  function decisionSentence(e) {
    var kind = DECISION_KIND[e.data.kind];
    if (!kind || (e.data.action !== 'decide' && e.data.action !== 'hold')) return null;
    var verdict = e.data.action === 'decide' ? e.data.verdict : '';
    var word = { approve: 'approved', reject: 'rejected' }[verdict] || 'held for you';
    var tone = verdict === 'approve' ? 'ok' : 'warn';
    return { text: kind + ' ' + word + ': ' + e.data.ref, kind: tone };
  }

  var SENTENCES = { verify: verifySentence, task: taskSentence, decision: decisionSentence };

  function feedEvents() {
    var list = typeof pipe !== 'undefined' && pipe.activity ? pipe.activity.events : [];
    var rows = [];
    list.slice().sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); }).forEach(function (e) {
      var make = SENTENCES[e.kind];
      var line = make && e.data ? make(e) : null;
      if (line) rows.push({ at: e.at, line: line });
    });
    return rows.slice(0, FEED_CAP);
  }

  function feedRow(r) {
    var hhmm = new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return Studio.tiles.feedRow({ title: r.line.text, time: hhmm, kind: r.line.kind });
  }

  function feedTile() {
    var list = feedEvents();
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
    var layout = bento.data.layout;
    var compact = layout && layout.density === 'compact' ? ' compact' : '';
    return '<div class="bento-grid' + compact + '">' + cells.join('') + '</div>';
  }

  // With the right panel hidden, open items stay visible in the header.
  function needsYouChip(model) {
    var hidden = typeof Studio.prefs === 'object' && Studio.prefs && Studio.prefs.rightPanel === false;
    var count = model ? model.needsYou.length : 0;
    if (!hidden || !count) return '';
    return '<button type="button" class="home-needs">Needs you · ' + count + '</button>';
  }

  function queueBtn(act, text, busyText, variant, icon) {
    var busy = bento.busy === act;
    return Studio.ui.button({ text: busy ? busyText : text, variant: variant, size: 'lg',
      icon: Studio.ui.line(icon), disabled: busy, data: { name: 'act', value: act } });
  }

  function queueOf() { return typeof pipe !== 'undefined' ? pipe.queue : null; }

  // Running and not owner-paused: the button offers Stop. Otherwise it offers Run (also resumes).
  function stopMode() {
    var q = queueOf();
    return !!q && q.running === true && q.state !== 'done' && q.state !== 'paused_owner';
  }

  function stopItem(act, text) {
    return '<button type="button" class="ui-btn ui-btn-sm ui-btn-outline" role="menuitem" data-act="' + act +
      '">' + esc(text) + '</button>';
  }

  function stopControl() {
    var stopping = bento.busy === 'home-stop-after' || bento.busy === 'home-stop-now';
    var open = bento.menu && !stopping;
    var btn = '<button type="button" class="ui-btn ui-btn-lg ui-btn-outline" id="home-stop-btn" ' +
      'data-act="home-stop-menu"' +
      ' aria-haspopup="menu" aria-expanded="' + open + '"' + (stopping ? ' disabled' : '') + '>' +
      (stopping ? 'Stopping...' : 'Stop queue') + '</button>';
    var menu = open ? '<div class="home-stop-menu" role="menu" aria-label="Stop queue" ' +
      'style="position:absolute;right:0;top:100%;z-index:20;display:flex;flex-direction:column;gap:4px;' +
      'padding:6px;background:var(--surface,#fff);border:1px solid var(--line,#ccc);border-radius:8px">' +
      stopItem('home-stop-after', 'Stop after current tasks') + stopItem('home-stop-now', 'Stop now') + '</div>' : '';
    return '<div class="home-stop" style="position:relative">' + btn + menu + '</div>';
  }

  function headContext(model) {
    var m = model ? Studio.activeMilestone(model) : null;
    if (!m) return '';
    return 'Milestone ' + m.id + ' · ' + m.name + ' · ' + m.done + ' of ' + m.total + ' tasks done';
  }

  function bentoHead(model) {
    var acts = [needsYouChip(model)];
    if (hasKey()) {
      var main = stopMode() ? stopControl() : queueBtn('home-run', 'Run queue', 'Starting...', 'primary', 'play');
      acts.push(queueBtn('home-pause', 'Pause all after step', 'Pausing...', 'outline', 'pause'), main);
    }
    return Studio.ui.pageHeader({ context: headContext(model), title: 'Mission Control', actions: acts });
  }

  // Where a header button posts: pause stops after the step, Run resumes an owner pause.
  function queueRequest(act) {
    if (act === 'home-pause') return { url: '/api/pipeline/queue/pause', body: { afterStep: true } };
    if (act === 'home-stop-after') return { url: '/api/pipeline/queue/stop', body: { now: false } };
    if (act === 'home-stop-now') return { url: '/api/pipeline/queue/stop', body: { now: true } };
    var q = queueOf();
    if (q && q.state === 'paused_owner') return { url: '/api/pipeline/queue/pause', body: { resume: true } };
    return { url: '/api/pipeline/queue/start', body: {} };
  }

  function queueCall(act) {
    return function () {
      var req = queueRequest(act);
      bento.menu = false;
      bento.busy = act;
      Studio.repaint('home');
      return postJson(req.url, req.body).then(null, function (e) { toast(e.message); }).then(function () {
        bento.busy = '';
        Studio.repaint('home');
      });
    };
  }

  function stopNow() {
    var ok = typeof window === 'undefined' || window.confirm('Stop now? Running tasks go back to pending.');
    return ok ? queueCall('home-stop-now')() : undefined;
  }

  function focusStop(sel) {
    var el = typeof document !== 'undefined' ? document.querySelector(sel) : null;
    if (el) el.focus();
  }

  function toggleStopMenu() {
    bento.menu = !bento.menu;
    Studio.repaint('home');
    focusStop(bento.menu ? '.home-stop-menu [role=menuitem]' : '#home-stop-btn');
  }

  function closeStopMenu() {
    if (!bento.menu) return;
    bento.menu = false;
    Studio.repaint('home');
    focusStop('#home-stop-btn');
  }

  function stopMenuKey(e) {
    if (!bento.menu) return;
    if (e.key === 'Escape') { closeStopMenu(); return; }
    var step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    var items = document.querySelectorAll('.home-stop-menu [role=menuitem]');
    var at = Array.prototype.indexOf.call(items, document.activeElement);
    e.preventDefault();
    items[(at + step + items.length) % items.length].focus();
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', stopMenuKey);
    document.addEventListener('click', function (e) {
      if (bento.menu && !e.target.closest('.home-stop')) { bento.menu = false; Studio.repaint('home'); }
    });
  }

  function retryTile() { return loadBento(); }
`;
