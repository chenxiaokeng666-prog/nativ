// Transcript rows: pure markup for one version 2 event, plus the filter and facts helpers.
export const transcriptRowsScript = String.raw`  var esc = Studio.ui.esc;
  var FILTERS = [
    { id: 'all', label: 'Everything', kinds: null },
    { id: 'messages', label: 'Messages', kinds: ['brief', 'say', 'owner'] },
    { id: 'tools', label: 'Tool calls', kinds: ['tool', 'check'] },
    { id: 'files', label: 'File changes', kinds: ['edit'] }
  ];
  var TOOL_INK = { Edit: 'var(--warn)', Write: 'var(--warn)', Check: 'var(--ok)' };

  function filterEvents(events, id) {
    var f = FILTERS.filter(function (x) { return x.id === id; })[0];
    if (!f || !f.kinds) return events.filter(function (e) { return e.kind !== 'status'; });
    return events.filter(function (e) { return f.kinds.indexOf(e.kind) !== -1; });
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }

  function clock(at) {
    var d = new Date(at);
    if (isNaN(d.getTime())) return '';
    return two(d.getHours()) + ':' + two(d.getMinutes());
  }

  function diffLine(line) {
    var cls = line.charAt(0) === '+' ? 'add' : line.charAt(0) === '-' ? 'del' : 'ctx';
    return '<div class="dl ' + cls + '" data-raw>' + esc(line) + '</div>';
  }

  function diffHtml(diff) {
    if (!diff) return '';
    return '<div class="diff">' + String(diff).split('\n').map(diffLine).join('') + '</div>';
  }

  function toolRow(name, target, result, resultInk, extra) {
    var ink = TOOL_INK[name] || 'var(--run)';
    return '<div class="tool"><div class="tool-top"><span class="tname" style="color:' + ink + '">' +
      esc(name) + '</span><span class="ttarget" data-raw>' + esc(target) + '</span>' +
      '<span class="tres" style="color:' + resultInk + '">' + esc(result) + '</span></div>' +
      (extra || '') + '</div>';
  }

  function avatar(who, tint) {
    return '<div class="av" style="background:' + tint.bg + ';color:' + tint.color + '">' + esc(who) + '</div>';
  }

  function bubble(text, meta, plain) {
    return '<div class="bubble' + (plain ? ' plain' : '') + '"><span data-raw>' + esc(text) +
      '</span><div class="meta">' + esc(meta) + '</div></div>';
  }

  var YOU_TINT = { color: 'var(--fg)', bg: 'var(--surface-2)' };

  function rowFor(e, ctx) {
    if (e.kind === 'brief') {
      return '<div class="brief"><div class="brief-head">Brief nativ gave the agent · ' + esc(clock(e.at)) +
        '</div><div class="brief-text" data-raw>' + esc(e.text) + '</div></div>';
    }
    if (e.kind === 'say') {
      return '<div class="msg">' + avatar(ctx.initial, ctx.tint) + bubble(e.text, clock(e.at), true) + '</div>';
    }
    if (e.kind === 'owner') {
      var note = ' · sent from Studio' + (e.deliveredStep ? ', delivered at step ' + e.deliveredStep : '');
      return '<div class="msg">' + avatar('You', YOU_TINT) + bubble(e.text, clock(e.at) + note, false) + '</div>';
    }
    if (e.kind === 'tool') {
      return toolRow(e.tool, e.target, e.result || '', e.ok === false ? 'var(--bad)' : 'var(--fg-3)');
    }
    if (e.kind === 'edit') {
      var sum = '+' + (e.added || 0) + ' −' + (e.removed || 0);
      return toolRow('Edit', e.path, sum, 'var(--fg-2)', diffHtml(e.diff));
    }
    if (e.kind === 'check') return checkRow(e);
    return '';
  }

  function checkRow(e) {
    var ink = e.pass ? 'var(--ok)' : 'var(--bad)';
    var word = (e.pass ? 'Passed' : 'Failed') + (e.attempt > 1 ? ' · try ' + e.attempt : '');
    var raw = Studio.ui.fold({ title: 'Raw output', body: '<pre class="raw" data-raw>' + esc(e.raw || '') + '</pre>' });
    return toolRow('Check', e.command, word + (e.summary ? ' · ' + e.summary : ''), ink,
      e.raw ? '<div class="tool-fold">' + raw + '</div>' : '');
  }

  function rowHtml(e, ctx) {
    var html = rowFor(e, ctx);
    return html ? '<li class="row" data-kind="' + esc(e.kind) + '">' + html + '</li>' : '';
  }

  function lastOf(events, kind) {
    var list = events.filter(function (e) { return e.kind === kind; });
    return list.length ? list[list.length - 1] : null;
  }

  function isLiveRun(events) {
    var s = lastOf(events, 'status');
    return !s || (s.state !== 'done' && s.state !== 'failed');
  }

  function modelWord(first) {
    if (!first.model) return null;
    var effort = Studio.names.effort(first.effort).replace(/^effort /, '');
    var model = Studio.names.model(first.model);
    return effort === Studio.names.unknown ? model : model + ' · ' + effort;
  }

  // Each fact is { label, value, mono?, html? }; a missing value shows "-", never a guess.
  function transcriptFacts(events) {
    var first = events[0] || {};
    var edits = events.filter(function (e) { return e.kind === 'edit'; });
    var add = 0, del = 0, step = 0;
    edits.forEach(function (e) { add += e.added || 0; del += e.removed || 0; });
    events.forEach(function (e) { if (e.step > step) step = e.step; });
    var check = lastOf(events, 'check');
    var steps = String(step) + (isLiveRun(events) ? ' · live' : '');
    var files = esc(edits.length) + ' <span class="plus">+' + add + '</span> <span class="minus">−' + del + '</span>';
    var checkWord = check ? (check.pass ? 'Passed' : 'Failed') + ' · try ' + (check.attempt || 1) : null;
    return [
      { label: 'Provider', value: first.engine || null, mono: true },
      { label: 'Model · effort', value: modelWord(first), mono: true },
      { label: 'Steps', value: steps },
      { label: 'Files changed', value: files, html: true },
      { label: 'Check', value: checkWord, ink: check && !check.pass ? 'bad' : 'ok' }
    ];
  }
`;
