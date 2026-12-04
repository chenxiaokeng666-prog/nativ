// Plain-words benchmark summary: verdict cards, by model or role rows, trend, suggestion.
export const summaryScript = String.raw`  var bsum = { by: 'model', data: null, error: '' };
  var MEASURE_LABEL = { firstTryRate: 'of tasks passed their check on the first try',
    fixAttempts: 'fix attempts per task', minutesToVerified: 'minutes from start to verified',
    scopeViolations: "edits outside a task's files" };
  var VERDICT_TONE = { 'On track': 'ok', 'Worth a look': 'warn', 'Not enough data': 'muted' };
  var NOT_REC_NOTE = '"Not recorded" is work finished before nativ logged who did it. ' +
    'It never counts toward a model.';

  function measureText(id, v) {
    if (v == null || isNaN(v)) return "-";
    if (id === "firstTryRate") return Math.round(v * 100) + "%";
    if (id === "minutesToVerified") return String(Math.round(v));
    return String(Math.round(v * 10) / 10);
  }

  function measureCard(m) {
    var tone = VERDICT_TONE[m.verdict] || 'muted';
    var last = m.last == null ? '' : ', last milestone ' + measureText(m.id, m.last);
    var target = m.target == null ? 'no target set' : 'target ' + measureText(m.id, m.target);
    var stat = Studio.tiles.stat({ label: MEASURE_LABEL[m.id] || String(m.id),
      value: m.verdict === 'Not enough data' ? null : measureText(m.id, m.value), hint: target + last });
    return '<div class="bsum-card" data-tone="' + tone + '"><span class="bsum-verdict">' +
      esc(m.verdict) + '</span>' + stat + '</div>';
  }

  function rateRow(r) {
    if (r.rate == null || !r.total) {
      return '<div class="bsum-row muted">' + esc(r.label) + ' <span>Not enough data</span></div>';
    }
    return Studio.tiles.progress({ label: r.label, done: r.passed, total: r.total });
  }

  function notRecordedRow(n) {
    if (!n) return '';
    return '<p class="bsum-notrec" style="opacity:.7"><b>Not recorded</b> ' + esc(n) + ' ' +
      esc(NOT_REC_NOTE) + '</p>';
  }

  function trendChart(trend) {
    var pts = (trend || []).filter(function (t) { return t.rate != null; });
    if (!pts.length) return '<p class="muted">Not enough data for a trend yet.</p>';
    var bars = pts.map(function (t) {
      var pct = Math.round(t.rate * 100);
      return '<div class="bsum-bar" title="' + esc(t.milestoneId + ' ' + pct + '%') +
        '"><span style="height:' + pct + '%"></span><em>' + esc(t.milestoneId) + '</em></div>';
    }).join('');
    return '<div class="bsum-trend" role="img" aria-label="First-try rate by milestone">' + bars + '</div>';
  }

  function suggestionCard(text) {
    if (!text) return '';
    return '<div class="bsum-suggest"><p>' + esc(text) + '</p><a class="btn" href="#models">' +
      'Open model settings</a></div>';
  }

  function toggle(by, text) {
    return '<button type="button" class="chip" data-act="bsum-by" data-by="' + by +
      '" aria-pressed="' + (bsum.by === by) + '">' + text + '</button>';
  }

  function benchSummary() {
    var intro = '<div class="bsum">';
    if (bsum.error && !bsum.data) {
      return intro + '<p class="bad" role="alert">' + esc(bsum.error) +
        '</p><button type="button" class="btn" data-act="bsum-retry">Retry</button></div>';
    }
    var d = bsum.data;
    if (!d) return intro + '<div class="skeleton"></div></div>';
    return intro + '<div class="bsum-cards">' + (d.measures || []).map(measureCard).join('') + '</div>' +
      '<div class="chips">' + toggle('model', 'By model') + toggle('role', 'By role') + '</div>' +
      (d.rows || []).map(rateRow).join('') + notRecordedRow(d.notRecorded) +
      '<h3>First-try rate by milestone</h3>' + trendChart(d.trend) + suggestionCard(d.suggestion) +
      '</div>';
  }

  function loadSummary() {
    return api('/api/pipeline/benchmarks/summary?by=' + bsum.by).then(function (body) {
      bsum.data = body;
      bsum.error = '';
    }, function (e) {
      bsum.error = e.message || 'Request failed';
    }).then(function () { Studio.repaint('benchmarks'); });
  }
`;
