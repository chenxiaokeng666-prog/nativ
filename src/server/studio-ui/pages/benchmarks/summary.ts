// Benchmarks as the canvas draws it: four verdict cards, bars by model or role, trend, suggestion.
export const summaryScript = String.raw`  var esc = Studio.ui.esc;
  var bsum = { by: 'model', data: null, error: '' };
  var MEASURE_LABEL = { firstTryRate: 'of tasks passed their check on the first try',
    fixAttempts: 'fix attempts per task, on average', minutesToVerified: 'from task start to verified',
    scopeViolations: 'time an agent wrote outside its files' };
  var VERDICT_INK = { 'On track': 'var(--ok)', 'Worth a look': 'var(--warn)', 'Not enough data': 'var(--fg-3)' };
  var NOT_ENOUGH = 'Not enough data';
  var NOT_REC_NOTE = '"Not recorded" is work finished before nativ logged who did it. ' +
    'It never counts toward a model.';
  var TREND_EMPTY = 'The trend starts after two finished milestones.';

  function round1(v) { return String(Math.round(v * 10) / 10); }

  function measureText(id, v) {
    if (v == null || isNaN(v)) return NOT_ENOUGH;
    if (id === 'firstTryRate') return Studio.fmt.pct(v);
    if (id === 'minutesToVerified') return Math.round(v) + ' min';
    return round1(v);
  }

  function targetText(m) {
    var text = measureText(m.id, m.target);
    return m.id === 'fixAttempts' ? text + ' or less' : text;
  }

  function sofarLine(m) {
    if (m.value != null || m.checked == null || m.needed == null) return '';
    return '<div class="bench-sofar">' + m.checked + ' of ' + m.needed + ' checked tasks so far</div>';
  }

  function measureCard(m) {
    var verdict = VERDICT_INK[m.verdict] ? m.verdict : NOT_ENOUGH;
    var fact = m.id === 'firstTryRate' ? ' data-fact="first-try"' : '';
    var empty = m.value == null ? ' bench-value-empty' : '';
    return '<section class="bench-card" data-measure="' + esc(m.id) + '">' +
      '<div class="bench-verdict" style="color:' + VERDICT_INK[verdict] + '">● ' + esc(verdict) + '</div>' +
      '<div class="bench-value' + empty + '"' + fact + '>' + esc(measureText(m.id, m.value)) + '</div>' +
      sofarLine(m) + '<div class="bench-label">' + esc(MEASURE_LABEL[m.id] || String(m.id)) + '</div>' +
      '<div class="bench-target">target ' + esc(targetText(m)) + ' · last milestone ' +
      esc(measureText(m.id, m.last)) + '</div></section>';
  }

  function cleanModel(label) {
    var part = String(label).split('·').pop();
    part = part.replace(/\b[sa]:\S+/g, '').replace(/[0-9a-f]{12,}/g, '');
    return Studio.names.model(part.trim() || label);
  }

  function rowName(label) {
    if (bsum.by === 'role') return Studio.names.role(label);
    var family = Studio.names.provider(label);
    var model = cleanModel(label);
    return family === Studio.names.unknown ? model : family.toLowerCase() + ' · ' + model;
  }

  // One row per name, even when the route sends the same model more than once.
  function mergeRows(rows) {
    var byName = {};
    var order = [];
    (rows || []).forEach(function (r) {
      var name = rowName(r.label);
      if (!byName[name]) { byName[name] = { label: name, passed: 0, total: 0, walls: [] }; order.push(name); }
      byName[name].passed += r.passed || 0;
      byName[name].total += r.total || 0;
      if (r.medianWallMs != null) byName[name].walls.push(r.medianWallMs);
    });
    return order.map(function (name) {
      var row = byName[name];
      return { label: row.label, passed: row.passed, total: row.total, wall: medianOf(row.walls) };
    });
  }

  function medianOf(values) {
    if (!values.length) return null;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function firstTryTarget(d) {
    var m = (d.measures || []).filter(function (x) { return x.id === 'firstTryRate'; })[0];
    return m && m.target != null ? m.target : null;
  }

  function wallText(ms) {
    if (ms == null) return 'not measured';
    return ms < 60000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60000) + ' min';
  }

  function barRow(r, target) {
    var rate = r.passed / r.total;
    var tone = target != null && rate < target ? 'warn' : 'ok';
    var text = r.passed + ' / ' + r.total + ' · ' + wallText(r.wall) + ' (median time)';
    return { label: r.label, pct: Math.round(rate * 100), text: text, tone: tone };
  }

  function noDataRow(r) {
    return '<div class="bar-row bar-row-none"><span class="bar-label">' + esc(r.label) + '</span>' +
      '<span class="bar-value">' + NOT_ENOUGH + '</span></div>';
  }

  function notRecordedRow(n) {
    if (!n) return '';
    return '<div class="bar-row bar-row-muted"><span class="bar-label">Not recorded</span>' +
      '<div class="bar-track" aria-hidden="true"><div class="bar-fill bar-fill-muted"></div></div>' +
      '<span class="bar-value">' + esc(n) + '</span></div><div class="bench-note">' +
      esc(NOT_REC_NOTE) + '</div>';
  }

  function barsTile(d) {
    var rows = mergeRows(d.rows);
    var target = firstTryTarget(d);
    var known = rows.filter(function (r) { return r.total > 0; }).map(function (r) {
      return barRow(r, target);
    });
    var unknown = rows.filter(function (r) { return !r.total; });
    return '<section class="bench-tile bench-span2"><h2 class="bench-h">Passed first try, by ' + bsum.by +
      '</h2>' + Studio.tiles.barRows({ rows: known }) + unknown.map(noDataRow).join('') +
      notRecordedRow(d.notRecorded) + '</section>';
  }

  function trendBody(d, target) {
    var points = (d.trend || []).filter(function (t) { return t.rate != null; }).map(function (t) {
      return { label: t.milestoneId, value: Math.round(t.rate * 100) };
    });
    if (points.length < 2) return '<p class="bench-note">' + TREND_EMPTY + '</p>';
    var pct = target == null ? undefined : Math.round(target * 100);
    return Studio.tiles.trend({ points: points, target: pct, label: 'First-try rate by milestone' });
  }

  function trendTile(d) {
    var active = Studio.activeMilestone(Studio.model);
    var attr = active ? ' data-milestone="' + esc(active.id) + '"' : '';
    return '<section class="bench-tile bench-span2 bench-trend" data-fact="milestone"' + attr +
      '><h2 class="bench-h">First-try rate by milestone</h2>' + trendBody(d, firstTryTarget(d)) + '</section>';
  }

  function suggestionTile(text) {
    if (!text) return '';
    return '<section class="bench-tile bench-full bench-suggest"><div class="bench-suggest-text">' +
      '<h2 class="bench-h">Suggestion</h2><p>' + esc(text) + '</p></div>' +
      Studio.ui.button({ text: 'Open model settings', variant: 'primary', size: 'lg',
        data: { name: 'act', value: 'bsum-models' } }) + '</section>';
  }

  function byPills() {
    var items = [{ id: 'model', label: 'By model' }, { id: 'role', label: 'By role' }];
    return Studio.ui.pills(items, bsum.by).replace(/data-pill=/g, 'data-act="bsum-by" data-pill=');
  }

  function benchHead() {
    return Studio.ui.pageHeader({ title: 'Benchmarks', actions: byPills(),
      sub: 'Is the team getting better? Green means on target, amber means worth a look.' });
  }

  function benchSummary() {
    if (bsum.error && !bsum.data) {
      return benchHead() + '<p class="bench-error" role="alert">' + esc(bsum.error) + '</p>' +
        Studio.ui.button({ text: 'Retry', data: { name: 'act', value: 'bsum-retry' } });
    }
    var d = bsum.data;
    if (!d) return benchHead() + Studio.ui.skeleton();
    return benchHead() + '<div class="bench-grid">' + (d.measures || []).map(measureCard).join('') +
      barsTile(d) + trendTile(d) + suggestionTile(d.suggestion) + '</div>';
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
