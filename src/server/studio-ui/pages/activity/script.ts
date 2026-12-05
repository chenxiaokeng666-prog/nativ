// Run list rows: one row per agent run, the time window and recent events. It is composed into the
// Transcripts script (transcript/runs-list.ts) and reads its own fetch, so it needs no page of its own.
export const activityScript = String.raw`  var WIN_KEY = 'nativ-studio:activity-window';
  var CHIPS = [{ id: '30m', label: '30m' }, { id: '2h', label: '2h' }, { id: 'today', label: 'Today' }];
  var STATUS = { active: 'Active', idle: 'Idle', stopped: 'Done', failed: 'Failed', paused: 'Paused' };
  var FEED_SHOW = 50, FEED_KEEP = 200;
  var chip = '30m';
  var feed = [];
  var seen = {};
  var lv = { lanes: [], events: [], error: '', loaded: false, busy: false };

  try {
    var saved = localStorage.getItem(WIN_KEY);
    if (saved === '30m' || saved === '2h' || saved === 'today') chip = saved;
  } catch (e) { /* storage blocked */ }

  function windowMinutes() {
    if (chip === '2h') return 120;
    if (chip === '30m') return 30;
    var now = new Date(Studio.now());
    var start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return Math.max(1, Math.floor((now.getTime() - start) / 60000));
  }

  function windowWords() {
    return chip === '2h' ? 'in the last 2 hours' : chip === 'today' ? 'today' : 'in the last 30 minutes';
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clockTime(iso) {
    var d = new Date(iso);
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function elapsed(ms) {
    var s = Math.max(0, Math.floor((ms || 0) / 1000));
    var h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? pad(h) + ':' : '') + pad(m) + ':' + pad(s % 60);
  }

  function ago(iso) {
    var s = Math.max(0, Math.round((Studio.now() - Date.parse(iso)) / 1000));
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.round(s / 60) + 'm ago';
    return Math.round(s / 3600) + 'h ago';
  }

  // "Worker · task-241"; a lane without a known role keeps its own label, never its id.
  function laneName(l) {
    var role = Studio.names.role(l.role);
    var who = role === Studio.names.unknown ? l.label : role;
    return l.task ? who + ' · ' + l.task.id : who;
  }

  function laneBtn(act, text, lane) {
    var html = Studio.ui.button({ text: text, data: { name: 'act', value: act } });
    return html.replace('<button ', '<button data-lane="' + esc(lane.id) + '" ');
  }

  function laneActions(l) {
    var out = laneBtn('act-open', 'Open', l);
    if (l.kind === 'runner' && l.task) out += laneBtn('act-console', 'Console', l);
    if (l.task) out += laneBtn('act-changes', 'View changes', l);
    return '<div class="lane-actions">' + out + '</div>';
  }

  function fileLine(l) {
    var f = l.files || { count: 0, top: [] };
    var known = l.tokens && l.tokens.total != null;
    var tok = known ? 'tokens ' + Number(l.tokens.total).toLocaleString('en-US') : 'tokens -';
    var names = (f.top || []).slice(0, 3).map(function (x) {
      var base = String(x.path || '').split('/').pop();
      return '<span class="mono file" title="' + esc(x.path) + '">' + esc(base) +
        ' +' + x.added + ' -' + x.removed + '</span>';
    }).join('');
    return '<div class="lane-l3"><span>' + f.count + (f.count === 1 ? ' file' : ' files') + '</span>' + names +
      '<span class="mono tok">' + esc(tok) + '</span></div>';
  }

  function laneRow(l) {
    var t = l.task;
    var st = STATUS[l.status] ? l.status : 'idle';
    var task = t ? '<span class="ttl" title="' + esc(t.title || t.id) + '">' + esc(t.title || '') + '</span>' :
      '<span class="none">No task</span>';
    var last = l.last ? '<span class="txt" title="' + esc(l.last.text) + '">' + esc(l.last.text) +
      '</span><span class="ago">' + esc(ago(l.last.at)) + '</span>' : '<span class="none">No activity yet</span>';
    return '<section class="lane" data-lane-id="' + esc(l.id) + '"><div class="lane-main">' +
      '<div class="lane-l1"><b class="lbl">' + esc(laneName(l)) + '</b><span class="mono model">' +
      esc(l.model || '-') + '</span>' + task +
      '<span class="act-st act-st-' + st + '"><i class="dot"></i>' + STATUS[st] + '</span>' +
      '<span class="mono time">' + elapsed(l.elapsedMs) + '</span></div>' +
      '<div class="lane-l2">' + last + '</div>' + fileLine(l) + '</div>' + laneActions(l) + '</section>';
  }

  function eventText(e) {
    var d = e.data || {};
    if (e.kind === 'tool') {
      if (d.spawn) return 'Agent ' + d.spawn.agentType;
      var what = d.path || d.program || '';
      var cnt = d.path && (d.added != null || d.removed != null) ? ' +' + (d.added || 0) + ' -' + (d.removed || 0) : '';
      return (d.name || 'tool') + (what ? ' ' + what : '') + cnt;
    }
    if (e.kind === 'verify') return d.pass ? 'verify passed' : 'verify failed';
    return e.kind + ' ' + (d.action || d.status || d.phase || d.rule || '');
  }

  function keyOf(e) { return e.cursor || e.at + e.kind + (e.lane && e.lane.id); }

  function absorb(events) {
    events.forEach(function (e) {
      var key = keyOf(e);
      if (seen[key]) return;
      seen[key] = true;
      feed.push(e);
    });
    if (feed.length > FEED_KEEP) {
      feed.slice(0, feed.length - FEED_KEEP).forEach(function (e) { delete seen[keyOf(e)]; });
      feed = feed.slice(-FEED_KEEP);
    }
  }

  function feedRow(e) {
    var ln = e.lane || {};
    var role = Studio.names.role(ln.role);
    var who = role === Studio.names.unknown ? (e.src === 'runner' ? 'Runner' : 'Main session') : role;
    var text = eventText(e);
    return '<li><span class="mono">' + clockTime(e.at) + '</span>' +
      '<span class="who">' + esc(who) + '</span><span class="mono tid">' + esc(e.task ? e.task.id : '') + '</span>' +
      '<span class="txt" title="' + esc(text) + '">' + esc(text) + '</span></li>';
  }

  function feedHtml() {
    if (!feed.length) return '';
    return '<ol class="feed" aria-label="Recent events">' + feed.slice(-FEED_SHOW).map(feedRow).join('') + '</ol>';
  }

  function windowPills() {
    var html = Studio.ui.pills(CHIPS, chip);
    return html.replace(/data-pill=/g, 'data-act="act-window" data-pill=');
  }

  function listEmptyHtml() {
    return '<div class="act-empty"><p>No agent activity ' + windowWords() + '.</p>' +
      '<p class="hint">Chat agents are recorded after <span class="mono">nativ setup</span>; ' +
      'Studio runs always are.</p></div>';
  }

  function listSkeletonHtml() {
    var lane = '<div class="lane"><div class="skel" style="width:60%"></div>' +
      '<div class="skel" style="width:90%"></div><div class="skel" style="width:40%"></div></div>';
    return lane + lane + lane;
  }

  function listErrorHtml() {
    return '<p class="tr-error" role="alert">' + esc(lv.error) + '</p>' +
      Studio.ui.button({ text: 'Retry', data: { name: 'act', value: 'act-retry' } });
  }

  function listStaleHtml() {
    return '<p class="notice" role="status">Showing the last synced data. Refresh failed: ' + esc(lv.error) + '</p>';
  }

  // Offline keeps the last rows on screen with a note; an error with nothing to show gets Retry.
  function listBodyHtml() {
    if (!lv.loaded) return listSkeletonHtml();
    if (lv.error && !lv.lanes.length) return listErrorHtml();
    var body = lv.lanes.length ? lv.lanes.map(laneRow).join('') : listEmptyHtml();
    return (lv.error ? listStaleHtml() : '') + '<div class="lanes">' + body + '</div>' + feedHtml();
  }

  // The window is asked again on every fetch, so "Today" keeps growing.
  function fetchList() {
    if (lv.busy) return Promise.resolve();
    lv.busy = true;
    return api('/api/pipeline/activity?windowMinutes=' + windowMinutes()).then(function (body) {
      lv.lanes = body.lanes || [];
      lv.events = body.events || [];
      lv.error = '';
      absorb(lv.events);
    }, function (e) {
      lv.error = e.message || 'Could not load the runs';
    }).then(function () { lv.busy = false; lv.loaded = true; Studio.repaint('transcripts'); });
  }

  function laneById(el) {
    var id = el.getAttribute('data-lane');
    return lv.lanes.filter(function (l) { return l.id === id; })[0] || null;
  }

  function setWindow(el) {
    chip = el.getAttribute('data-pill');
    try { localStorage.setItem(WIN_KEY, chip); } catch (e) { /* storage blocked */ }
    lv.loaded = false;
    lv.busy = false;
    Studio.repaint('transcripts');
    return fetchList();
  }

  function withLane(fn) { return function (el) { var l = laneById(el); if (l) fn(l); }; }
`;
