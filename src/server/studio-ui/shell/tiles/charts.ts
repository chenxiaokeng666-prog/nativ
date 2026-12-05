// Pure chart renderer chunk: Studio.charts (sparkline, dayBars, segments, stackedMix, trendLine).
export const chartsScript = String.raw`  // ─── Charts (pure) ──────────────────────────────────────────────────────────
  Studio.charts = Studio.charts || {};

  var NO_DATA = 'Not enough data';
  var SEGMENT_KINDS = { done: 1, run: 1, wait: 1 };

  function chartNote(cls, text) {
    return '<div class="chart-note ' + cls + '">' + esc(text) + '</div>';
  }

  function finite(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function scaleY(v, min, max, top, bottom) {
    if (max === min) return Math.round((top + bottom) / 2 * 10) / 10;
    return Math.round((bottom - (v - min) / (max - min) * (bottom - top)) * 10) / 10;
  }

  /** props = { values: number[], label }. One point per milestone; under 2 points says so. */
  Studio.charts.sparkline = function (props) {
    var values = (props.values || []).filter(finite);
    if (values.length < 2) return chartNote('chart-empty', NO_DATA);
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var pts = values.map(function (v, i) {
      return Math.round(i / (values.length - 1) * 200) + ',' + scaleY(v, min, max, 4, 44);
    }).join(' ');
    return '<svg class="chart-spark" role="img" aria-label="' + esc(props.label || '') + '" viewBox="0 0 200 48" ' +
      'width="100%" height="44" preserveAspectRatio="none"><polyline points="' + pts +
      '" fill="none" stroke="var(--ok)" stroke-width="2"></polyline></svg>';
  };

  /**
   * props = { days: [{ name, value }], label, total? }. value null = price unknown: no bar.
   * The highest day is drawn in the run color; the caption names it by weekday.
   */
  Studio.charts.dayBars = function (props) {
    var days = props.days || [];
    var known = days.filter(function (d) { return finite(d.value); });
    var max = known.reduce(function (m, d) { return Math.max(m, d.value); }, 0);
    var top = known.filter(function (d) { return d.value === max; })[0];
    var bars = days.map(function (d, i) {
      if (!finite(d.value) || max <= 0) return '';
      var h = Math.max(2, Math.round(d.value / max * 62));
      var fill = d === top ? 'var(--run)' : 'var(--line-2)';
      return '<rect x="' + (2 + i * 20) + '" y="' + (70 - h) + '" width="14" height="' + h +
        '" rx="3" fill="' + fill + '"></rect>';
    }).join('');
    var svg = '<svg class="chart-bars" role="img" aria-label="' + esc(props.label || '') +
      '" viewBox="0 0 140 70" width="100%" height="72">' + bars + '</svg>';
    var unknown = days.filter(function (d) { return !finite(d.value); }).map(function (d) {
      return chartNote('chart-unknown', d.name + ': price unknown');
    }).join('');
    var high = top && max > 0 ? chartNote('chart-high', top.name + ' highest') : '';
    return svg + high + unknown;
  };

  /** props = { parts: [{ count, kind: done|run|wait, label }] }. Flex shares follow the counts. */
  Studio.charts.segments = function (props) {
    var parts = (props.parts || []).filter(function (p) { return p.count > 0; });
    var bar = parts.map(function (p) {
      var kind = SEGMENT_KINDS[p.kind] ? p.kind : 'wait';
      return '<span class="seg seg-' + kind + '" style="flex:' + p.count + '"></span>';
    }).join('');
    var words = (props.parts || []).map(function (p) { return p.count + ' ' + p.label; }).join(' · ');
    return '<div class="chart-segments" role="img" aria-label="' + esc(words) + '">' + bar + '</div>' +
      chartNote('chart-words', words);
  };

  /** props = { parts: [{ label, value, tone: 1-4 }] }. Legend percent is of the known total. */
  Studio.charts.stackedMix = function (props) {
    var parts = (props.parts || []).filter(function (p) { return p.value > 0; });
    var total = parts.reduce(function (s, p) { return s + p.value; }, 0);
    if (!total) return chartNote('chart-empty', NO_DATA);
    var bar = parts.map(function (p, i) {
      return '<span class="mix-seg mix-' + (i % 4 + 1) + '" style="flex:' + p.value + '"></span>';
    }).join('');
    var legend = parts.map(function (p, i) {
      return '<li><span class="mix-dot mix-' + (i % 4 + 1) + '"></span>' + esc(p.label) + ' ' +
        Math.round(p.value / total * 100) + '%</li>';
    }).join('');
    return '<div class="chart-mix">' + bar + '</div><ul class="chart-legend">' + legend + '</ul>';
  };

  /**
   * props = { points: [{ label, value 0-100 }], target?, label }. Under 2 points says so.
   * Axis labels show the first, middle and last point.
   */
  Studio.charts.trendLine = function (props) {
    var points = (props.points || []).filter(function (p) { return finite(p.value); });
    if (points.length < 2) return chartNote('chart-empty', NO_DATA);
    var step = 340 / (points.length - 1);
    var xy = points.map(function (p, i) {
      return { x: Math.round(40 + i * step), y: scaleY(p.value, 0, 100, 20, 120), label: p.label };
    });
    var grid = [20, 70, 120].map(function (y) {
      return '<line x1="30" y1="' + y + '" x2="390" y2="' + y + '" stroke="var(--surface-2)"></line>';
    }).join('');
    var goal = finite(props.target) ? '<line x1="30" y1="' + scaleY(props.target, 0, 100, 20, 120) +
      '" x2="390" y2="' + scaleY(props.target, 0, 100, 20, 120) + '" stroke="var(--ok)" ' +
      'stroke-dasharray="4 4" opacity="0.6"></line><text x="392" y="' +
      (scaleY(props.target, 0, 100, 20, 120) - 4) + '" fill="var(--ok)" font-size="10" ' +
      'text-anchor="end" font-family="Inter">target ' + props.target + '%</text>' : '';
    var line = '<polyline points="' + xy.map(function (p) { return p.x + ',' + p.y; }).join(' ') +
      '" fill="none" stroke="var(--run)" stroke-width="2.5"></polyline>';
    var last = xy[xy.length - 1];
    var dot = '<circle cx="' + last.x + '" cy="' + last.y + '" r="4" fill="var(--run)"></circle>';
    var ticks = [0, Math.floor((xy.length - 1) / 2), xy.length - 1].filter(function (v, i, a) {
      return a.indexOf(v) === i;
    }).map(function (i) {
      return '<text x="' + xy[i].x + '" y="145" fill="var(--fg-3)" font-size="10" text-anchor="middle" ' +
        'font-family="Inter">' + esc(xy[i].label) + '</text>';
    }).join('');
    return '<svg class="chart-trend" role="img" aria-label="' + esc(props.label || '') +
      '" viewBox="0 0 400 160" width="100%" height="170">' + grid + goal + line + dot + ticks + '</svg>';
  };

`;
