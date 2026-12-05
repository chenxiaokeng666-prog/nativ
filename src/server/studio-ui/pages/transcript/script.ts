import { transcriptRowsScript } from './rows.js';
import { runsListScript } from './runs-list.js';

// Transcript page: one run or lane, loaded once and then appended from transcript_event.
export const transcriptScript = transcriptRowsScript + runsListScript + String.raw`
  var SHOW_LAST = 300;
  var PAUSE_TITLE = 'Pauses all agents after their current step';
  var tv = { id: '', taskId: '', events: [], filter: 'all', error: '', loading: false, busy: false,
    all: false, es: null, list: false };

  function scroller() { return document.getElementById('main') || document.scrollingElement; }

  function atBottom() {
    var el = scroller();
    if (!el) return true;
    return el.scrollTop + el.clientHeight >= el.scrollHeight - 40;
  }

  function followIfNeeded(was) {
    var el = scroller();
    if (was && el) el.scrollTop = el.scrollHeight;
  }

  function newestRun(runs) {
    var list = runs.slice().sort(function (a, b) { return String(b.startedAt).localeCompare(String(a.startedAt)); });
    var live = list.filter(function (r) { return r.status === 'running'; });
    return live[0] || null;
  }

  function roleOf() { return tv.taskId ? 'worker' : 'pm'; }

  function ctxFor() {
    var first = tv.events[0] || {};
    return { initial: Studio.names.avatar(roleOf()), tint: Studio.names.tint(first.engine || first.model) };
  }

  // The text after "Agents" opens the task drawer when there is a task, as the click lands on the line.
  function crumbsHtml() {
    var who = Studio.names.role(roleOf()) + (tv.taskId ? ' · ' + tv.taskId : '');
    var open = tv.taskId ? ' data-act="tr-task" title="Open ' + esc(tv.taskId) + '"' : '';
    return '<div class="crumbs"' + open + '><button type="button" class="crumb-link" data-act="tr-agents">' +
      'Agents</button> / ' + esc(who) + '</div>';
  }

  function headHtml() {
    var actions = Studio.ui.button({ text: 'Download', data: { name: 'act', value: 'tr-download' } });
    if (Studio.hasKey()) {
      var pause = Studio.ui.button({ text: 'Pause after step', data: { name: 'act', value: 'tr-pause' } });
      actions = pause.replace('<button ', '<button title="' + PAUSE_TITLE + '" ') + actions;
    }
    return '<header class="thead"><div class="thead-text">' + crumbsHtml() + '<h1>Full transcript</h1></div>' +
      '<div class="thead-acts">' + actions + '</div></header>';
  }

  function factHtml(f) {
    var cls = 'fact-value' + (f.mono ? ' mono' : '') + (f.ink ? ' ink-' + f.ink : '');
    var value = f.value == null ? '-' : f.html ? f.value : esc(f.value);
    return '<div class="fact"><div class="fact-label">' + esc(f.label) + '</div><div class="' + cls + '">' +
      value + '</div></div>';
  }

  function factsHtml() {
    return '<div class="facts">' + transcriptFacts(tv.events).map(factHtml).join('') + '</div>';
  }

  function pillsHtml() {
    var html = Studio.ui.pills(FILTERS, tv.filter);
    return html.replace(/data-pill=/g, 'data-act="tr-filter" data-pill=');
  }

  function tailHtml() {
    if (!isLiveRun(tv.events)) return '';
    return '<div class="live"><i class="live-dot"></i>Working… new steps appear here as they happen</div>';
  }

  function rowsHtml() {
    var list = filterEvents(tv.events, tv.filter);
    var more = '';
    if (!tv.all && list.length > SHOW_LAST) {
      more = '<li class="row">' + Studio.ui.button({ text: 'Show ' + (list.length - SHOW_LAST) + ' earlier steps',
        data: { name: 'act', value: 'tr-earlier' } }) + '</li>';
      list = list.slice(-SHOW_LAST);
    }
    var ctx = ctxFor();
    return '<ol class="rows">' + more + list.map(function (e) { return rowHtml(e, ctx); }).join('') + '</ol>';
  }

  function renderTranscript() {
    if (tv.list) return runsListHtml();
    if (!tv.id) return Studio.ui.skeleton();
    if (tv.loading) return Studio.ui.skeleton();
    if (tv.error) {
      return '<div class="transcript">' + headHtml() + '<p class="tr-error" role="alert">' + esc(tv.error) +
        '</p>' + Studio.ui.button({ text: 'Retry', data: { name: 'act', value: 'tr-retry' } }) + '</div>';
    }
    return '<div class="transcript">' + headHtml() + factsHtml() + pillsHtml() + rowsHtml() + tailHtml() +
      '</div>';
  }

  function lastSeq() {
    return tv.events.length ? tv.events[tv.events.length - 1].seq : 0;
  }

  function load() {
    var url = '/api/pipeline/transcripts/lane?id=' + encodeURIComponent(tv.id) + '&after=' + lastSeq();
    if (tv.busy) return Promise.resolve();
    tv.busy = true;
    tv.loading = !tv.events.length;
    return api(url).then(function (body) {
      tv.events = tv.events.concat(body.events);
      tv.error = '';
    }, function (e) {
      tv.error = e.message || 'Could not load the transcript';
    }).then(function () { tv.busy = false; tv.loading = false; Studio.repaint('transcripts'); });
  }

  function onLive(msg) {
    var data;
    try { data = JSON.parse(msg.data); } catch (err) { return; }
    var id = data.runId || data.laneId;
    if (id !== tv.id || !data.event || data.event.seq <= lastSeq()) return;
    var was = atBottom();
    tv.events.push(data.event);
    Studio.repaint('transcripts');
    followIfNeeded(was);
  }

  function listen() {
    stopListening();
    if (typeof EventSource !== 'function') return;
    tv.es = new EventSource('/api/events');
    tv.es.addEventListener('transcript_event', onLive);
    tv.es.addEventListener('activity_change', function () { if (tv.list) fetchList(); });
  }

  function stopListening() {
    if (tv.es) tv.es.close();
    tv.es = null;
  }

  function reset(id, taskId) {
    stopListening();
    tv = { id: id, taskId: taskId || '', events: [], filter: 'all', error: '', loading: false, busy: false,
      all: false, es: null, list: false };
  }

  Studio.openTranscript = function (id, taskId) {
    reset(id, taskId);
    Studio.go('transcripts');
  };

  // "All runs", the palette and #activity always open the list.
  Studio.openRunList = function () {
    reset('', '');
    tv.list = true;
    Studio.go('transcripts');
  };

  function download() {
    var text = tv.events.map(function (e) { return JSON.stringify(e); }).join('\n') + '\n';
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' }));
    a.download = tv.id + '.jsonl';
    a.click();
  }

  function pause() {
    return Studio.postJson('/api/pipeline/queue/pause', { afterStep: true }).then(function () {
      toast(PAUSE_TITLE + '.', 'ok');
    }, function (e) { toast(e.message, 'bad'); });
  }

  function pickRun() {
    if (tv.id || tv.list) return false;
    if (pipe.loaded && !pipe.loaded.runs) return false;
    var run = newestRun(pipe.runs || []);
    if (run) reset(run.runId, run.taskId);
    else tv.list = true;
    return !!run;
  }

  function show() {
    if (tv.list) { fetchList(); listen(); return; }
    if (!tv.id) return;
    load();
    listen();
  }

  function wantsList() {
    if (!Studio.wantRunList) return;
    Studio.wantRunList = false;
    reset('', '');
    tv.list = true;
  }

  var trActions = {
    actions: {
      'tr-filter': function (el) { tv.filter = el.getAttribute('data-pill'); Studio.repaint('transcripts'); },
      'tr-download': download,
      'tr-pause': pause,
      'tr-agents': function () { Studio.go('agents'); },
      'tr-task': function () { Studio.openTask(tv.taskId); },
      'tr-earlier': function () { tv.all = true; Studio.repaint('transcripts'); },
      'tr-retry': function () { tv.error = ''; tv.events = []; return load(); }
    }
  };
  Object.keys(runsListActions).forEach(function (k) { trActions.actions[k] = runsListActions[k]; });

  Studio.registerPage('transcripts', {
    deps: ['runs', 'session'],
    render: function () { if (pickRun()) show(); return renderTranscript(); },
    onShow: function () { wantsList(); if (!pickRun()) show(); },
    actions: trActions.actions
  });
`;
