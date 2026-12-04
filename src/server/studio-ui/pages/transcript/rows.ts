// Transcript rows: pure markup for one version 2 event, plus the filter and facts helpers.
export const transcriptRowsScript = String.raw`  var esc = Studio.ui.esc;
  var FILTERS = [
    { key: 'all', label: 'Everything', kinds: null },
    { key: 'messages', label: 'Messages', kinds: ['brief', 'say', 'owner'] },
    { key: 'tools', label: 'Tool calls', kinds: ['tool', 'check'] },
    { key: 'files', label: 'File changes', kinds: ['edit'] }
  ];

  function filterEvents(events, key) {
    var f = FILTERS.filter(function (x) { return x.key === key; })[0];
    if (!f || !f.kinds) return events.filter(function (e) { return e.kind !== 'status'; });
    return events.filter(function (e) { return f.kinds.indexOf(e.kind) !== -1; });
  }

  function clock(at) {
    var d = new Date(at);
    if (isNaN(d.getTime())) return '';
    return (d.getHours() < 10 ? '0' : '') + d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
  }

  function diffHtml(diff) {
    return '<pre class="diff">' + String(diff || '').split('\n').map(function (line) {
      var cls = line.charAt(0) === '+' ? 'add' : line.charAt(0) === '-' ? 'del' : '';
      return '<span class="' + cls + '">' + esc(line) + '</span>';
    }).join('\n') + '</pre>';
  }

  var ROW = {
    brief: function (e) {
      return '<div class="card brief"><b>Brief nativ gave the agent · ' + esc(clock(e.at)) + '</b><p>' +
        esc(e.text) + '</p></div>';
    },
    say: function (e) {
      return '<div class="msg"><span class="avatar" aria-hidden="true">A</span><p>' + esc(e.text) + '</p></div>';
    },
    owner: function (e) {
      var note = 'sent from Studio' + (e.deliveredStep ? ', delivered at step ' + e.deliveredStep : '');
      return '<div class="msg owner"><span class="avatar" aria-hidden="true">Y</span><div><p>' + esc(e.text) +
        '</p><small>' + esc(note) + '</small></div></div>';
    },
    tool: function (e) {
      return '<div class="tool"><span class="tname">' + esc(e.tool) + '</span> <code>' + esc(e.target) +
        '</code> <span class="res" data-ok="' + (e.ok !== false) + '">' + esc(e.result || '') + '</span></div>';
    },
    edit: function (e) {
      return '<div class="edit"><code>' + esc(e.path) + '</code> <span class="ok">+' + (e.added || 0) +
        '</span> <span class="bad">-' + (e.removed || 0) + '</span>' + diffHtml(e.diff) + '</div>';
    },
    check: function (e) {
      var word = e.pass ? 'Passed' : 'Failed';
      return '<div class="check"><code>' + esc(e.command) + '</code> <b data-pass="' + !!e.pass + '">' + word +
        ' · try ' + (e.attempt || 1) + '</b> ' + esc(e.summary || '') + '<details><summary>Raw output</summary>' +
        '<pre>' + esc(e.raw || '') + '</pre></details></div>';
    }
  };

  function rowHtml(e) {
    var fn = ROW[e.kind];
    return fn ? '<li class="row" data-kind="' + esc(e.kind) + '">' + fn(e) + '</li>' : '';
  }

  function lastOf(events, kind) {
    var list = events.filter(function (e) { return e.kind === kind; });
    return list.length ? list[list.length - 1] : null;
  }

  function isLiveRun(events) {
    var s = lastOf(events, 'status');
    return !s || (s.state !== 'done' && s.state !== 'failed');
  }

  function transcriptFacts(events) {
    var first = events[0] || {};
    var edits = events.filter(function (e) { return e.kind === 'edit'; });
    var add = 0, del = 0, step = 0;
    edits.forEach(function (e) { add += e.added || 0; del += e.removed || 0; });
    events.forEach(function (e) { if (e.step > step) step = e.step; });
    var check = lastOf(events, 'check');
    var model = first.model || '';
    if (model && first.effort) model += ' · ' + first.effort;
    return [
      ['Provider', first.engine || '-'],
      ['Model · effort', model || '-'],
      ['Steps', step + (isLiveRun(events) ? ' · live' : '')],
      ['Files changed', edits.length + ' +' + add + ' −' + del],
      ['Check', check ? (check.pass ? 'Passed' : 'Failed') + ' · try ' + (check.attempt || 1) : '-']
    ];
  }
`;
