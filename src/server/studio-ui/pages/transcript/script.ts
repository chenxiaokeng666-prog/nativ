import { transcriptRowsScript } from './rows.js';

// Transcript page: one run or lane, loaded once and then appended from transcript_event.
export const transcriptScript = transcriptRowsScript + String.raw`
  var tv = { id: '', taskId: '', events: [], filter: 'all', error: '', es: null };

  function chipBtn(f) {
    return '<button type="button" class="chip" data-act="tr-filter" data-key="' + f.key +
      '" aria-pressed="' + (tv.filter === f.key) + '">' + esc(f.label) + '</button>';
  }

  function factsHtml() {
    return '<dl class="facts">' + transcriptFacts(tv.events).map(function (f) {
      return '<div><dt>' + esc(f[0]) + '</dt><dd>' + esc(f[1]) + '</dd></div>';
    }).join('') + '</dl>';
  }

  function headHtml() {
    var who = tv.taskId ? 'Worker · ' + tv.taskId : tv.id;
    return '<div class="crumbs">Agents / ' + esc(who) + '</div><div class="head"><h1>Full transcript</h1>' +
      '<div class="acts"><button type="button" class="btn" data-act="tr-pause">Pause after step</button>' +
      '<button type="button" class="btn" data-act="tr-download">Download</button></div></div>';
  }

  function tailHtml() {
    if (!isLiveRun(tv.events)) return '';
    return '<p class="tail">Working... new steps appear here as they happen</p>';
  }

  function renderTranscript() {
    if (!tv.id) return '<div class="transcript"><p>Open a transcript from an agent or a task.</p></div>';
    if (tv.error) return '<div class="transcript">' + headHtml() + '<p class="bad" role="alert">' +
      esc(tv.error) + '</p></div>';
    var rows = filterEvents(tv.events, tv.filter).map(rowHtml).join('');
    return '<div class="transcript">' + headHtml() + factsHtml() + '<div class="chips">' +
      FILTERS.map(chipBtn).join('') + '</div><ol class="rows">' + rows + '</ol>' + tailHtml() + '</div>';
  }

  function lastSeq() {
    return tv.events.length ? tv.events[tv.events.length - 1].seq : 0;
  }

  function load() {
    var url = '/api/pipeline/transcripts/lane?id=' + encodeURIComponent(tv.id) + '&after=' + lastSeq();
    return api(url).then(function (body) {
      tv.events = tv.events.concat(body.events);
      tv.error = '';
    }, function (e) {
      tv.error = e.message || 'Could not load the transcript';
    }).then(function () { Studio.repaint('transcripts'); });
  }

  function onLive(msg) {
    var data;
    try { data = JSON.parse(msg.data); } catch (err) { return; }
    var id = data.runId || data.laneId;
    if (id !== tv.id || !data.event || data.event.seq <= lastSeq()) return;
    tv.events.push(data.event);
    Studio.repaint('transcripts');
  }

  function listen() {
    stopListening();
    if (typeof EventSource !== 'function') return;
    tv.es = new EventSource('/api/events');
    tv.es.addEventListener('transcript_event', onLive);
  }

  function stopListening() {
    if (tv.es) tv.es.close();
    tv.es = null;
  }

  Studio.openTranscript = function (id, taskId) {
    tv = { id: id, taskId: taskId || '', events: [], filter: 'all', error: '', es: null };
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
    return Studio.postJson('/api/pipeline/queue/pause', { afterStep: true }).then(function (b) {
      toast(b.message || 'Will pause after this step.', 'ok');
    }, function (e) { toast(e.message, 'bad'); });
  }

  Studio.registerPage('transcripts', {
    deps: [],
    render: function () { return renderTranscript(); },
    onShow: function () { if (tv.id) { load(); listen(); } },
    actions: {
      'tr-filter': function (el) { tv.filter = el.getAttribute('data-key'); Studio.repaint('transcripts'); },
      'tr-download': download,
      'tr-pause': pause
    }
  });
`;
