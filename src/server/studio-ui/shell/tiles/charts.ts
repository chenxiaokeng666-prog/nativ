// Pure chart renderer chunk: Studio.tiles sparkline, dayBars, segments, mixBar, trend, barRows.
export const chartsScript = String.raw`  // ─── Charts (pure) ──────────────────────────────────────────────────────────
  Studio.tiles = Studio.tiles || {};

  var NO_DATA = 'Not enough data';
  var SEGMENT_KINDS = { done: 1, run: 1, wait: 1 };

  function chartNote(cls, text) {
    return '<div class="chart-note ' + cls + '">' + esc(text) + '</div>';
  }

  function finite(v) {
    return typeof v === 'number' && isFinite(v);
  }

  function round1(v) {
    return Math.round(v * 10) / 10;
  }

  function scaleY(v, min, max, top, bottom) {
    if (max === min) return round1((top + bottom) / 2);
    return round1(bottom - (v - min) / (max - min) * (bottom - top));
  }

  function svgLabel(props, fallback) {
    return esc(props.label || fallback);
  }

  /** props = { values: number[], label? }. One point per milestone; under 2 points says so. */
  Studio.tiles.sparkline = function (props) {
    var values = (props.values || []).filter(finite);
    if (values.length < 2) return chartNote('chart-empty', NO_DATA);
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var pts = values.map(function (v, i) {
      return Math.round(i / (values.length - 1) * 200) + ',' + scaleY(v, min, max, 4, 44);
    }).join(' ');
    return '<svg class="chart-spark" role="img" aria-label="' + svgLabel(props, values.join(', ')) +
      '" viewBox="0 0 200 48" width="100%" height="44" preserveAspectRatio="none">' +
      '<polyline aria-hidden="true" points="' + pts +
      '" fill="none" stroke="var(--ok)" stroke-width="2"></polyline></svg>';
  };

  /** props = { days: [{ name, value }], label? }. value null = price unknown: no bar, no number. */
  Studio.tiles.dayBars = function (props) {
    var days = props.days || [];
    var known = days.filter(function (d) { return finite(d.value) && d.value >= 0; });
    var max = known.reduce(function (m, d) { return Math.max(m, d.value); }, 0);
    var top = known.filter(function (d) { return d.value === max; })[0];
    var bars = days.map(function (d, i) {
      if (known.indexOf(d) < 0 || max <= 0) return '';
      var h = Math.max(2, Math.round(d.value / max * 62));
      var fill = d === top ? 'var(--run)' : 'var(--line-2)';
      return '<rect aria-hidden="true" x="' + (2 + i * 20) + '" y="' + (70 - h) + '" width="14" height="' +
        h + '" rx="3" fill="' + fill + '"></rect>';
    }).join('');
    var words = days.map(function (d) {
      return d.name + ' ' + (known.indexOf(d) < 0 ? 'price unknown' : d.value);
    }).join(', ');
    var svg = '<svg class="chart-bars" role="img" aria-label="' + svgLabel(props, words) +
      '" viewBox="0 0 140 70" width="100%" height="72">' + bars + '</svg>';
    var unknown = days.filter(function (d) { return known.indexOf(d) < 0; }).map(function (d) {
      return chartNote('chart-unknown', d.name + ': price unknown');
    }).join('');
    var high = top && max > 0 ? chartNote('chart-high', top.name + ' highest') : '';
    return svg + high + unknown;
  };

  /** props = { parts: [{ count, kind: done|run|wait, label }] }. Flex shares follow the counts. */
  Studio.tiles.segments = function (props) {
    var all = props.parts || [];
    var parts = all.filter(function (p) { return finite(p.count) && p.count > 0; });
    var bar = parts.map(function (p) {
      var kind = SEGMENT_KINDS[p.kind] ? p.kind : 'wait';
      return '<span class="seg seg-' + kind + '" aria-hidden="true" style="flex:' + p.count + '"></span>';
    }).join('');
    var words = all.map(function (p) { return (finite(p.count) ? p.count : 0) + ' ' + p.label; })
      .join(' · ');
    return '<div class="chart-segments" role="img" aria-label="' + esc(words) + '">' + bar + '</div>' +
      chartNote('chart-words', words);
  };

  /** props = { parts: [{ label, value }] }. Legend percent is of the known total. */
  Studio.tiles.mixBar = function (props) {
    var parts = (props.parts || []).filter(function (p) { return finite(p.value) && p.value > 0; });
    var total = parts.reduce(function (s, p) { return s + p.value; }, 0);
    if (!total) return chartNote('chart-empty', NO_DATA);
    var pct = function (p) { return Math.round(p.value / total * 100); };
    var tone = function (p, i) { return p.color ? '' : ' mix-' + (i % 4 + 1); };
    var bar = parts.map(function (p, i) {
      var bg = p.color ? 'background:' + esc(p.color) + ';' : '';
      return '<span class="mix-seg' + tone(p, i) + '" aria-hidden="true" style="' + bg + 'flex:' +
        p.value + '"></span>';
    }).join('');
    var legend = parts.map(function (p, i) {
      var col = p.color ? ' style="color:' + esc(p.color) + '"' : '';
      return '<li><span class="mix-dot' + tone(p, i) + '" aria-hidden="true"' + col + '>●</span>' +
        esc(p.label) + ' ' + pct(p) + '%</li>';
    }).join('');
    var words = parts.map(function (p) { return p.label + ' ' + pct(p) + '%'; }).join(', ');
    return '<div class="chart-mix" role="img" aria-label="' + esc(words) + '">' + bar +
      '</div><ul class="chart-legend" aria-hidden="true">' + legend + '</ul>';
  };

  function targetLine(target) {
    if (!finite(target)) return '';
    var y = scaleY(target, 0, 100, 20, 120);
    return '<line aria-hidden="true" x1="30" y1="' + y + '" x2="390" y2="' + y + '" stroke="var(--ok)" ' +
      'stroke-dasharray="4 4" opacity="0.6"></line><text aria-hidden="true" x="392" y="' + (y - 4) +
      '" fill="var(--ok)" font-size="10" text-anchor="end" font-family="Inter">target ' + target + '%</text>';
  }

  /** props = { points: [{ label, value 0-100 }], target?, label? }. Under 2 points says so. */
  Studio.tiles.trend = function (props) {
    var points = (props.points || []).filter(function (p) { return finite(p.value); });
    if (points.length < 2) return chartNote('chart-empty', NO_DATA);
    var step = 340 / (points.length - 1);
    var xy = points.map(function (p, i) {
      var v = Math.min(100, Math.max(0, p.value));
      return { x: Math.round(40 + i * step), y: scaleY(v, 0, 100, 20, 120), label: p.label };
    });
    var grid = [20, 70, 120].map(function (y) {
      return '<line aria-hidden="true" x1="30" y1="' + y + '" x2="390" y2="' + y +
        '" stroke="var(--surface-2)"></line>';
    }).join('');
    var line = '<polyline aria-hidden="true" points="' +
      xy.map(function (p) { return p.x + ',' + p.y; }).join(' ') +
      '" fill="none" stroke="var(--run)" stroke-width="2.5"></polyline>';
    var last = xy[xy.length - 1];
    var dot = '<circle aria-hidden="true" cx="' + last.x + '" cy="' + last.y + '" r="4" fill="var(--run)">' +
      '</circle>';
    var ticks = [0, Math.floor((xy.length - 1) / 2), xy.length - 1].filter(function (v, i, a) {
      return a.indexOf(v) === i;
    }).map(function (i) {
      return '<text aria-hidden="true" x="' + xy[i].x + '" y="145" fill="var(--fg-3)" font-size="10" ' +
        'text-anchor="middle" font-family="Inter">' + esc(xy[i].label) + '</text>';
    }).join('');
    var words = points.map(function (p) { return p.label + ' ' + p.value + '%'; }).join(', ');
    return '<svg class="chart-trend" role="img" aria-label="' + svgLabel(props, words) +
      '" viewBox="0 0 400 160" width="100%" height="170">' + grid + targetLine(props.target) + line +
      dot + ticks + '</svg>';
  };

  /** props = { rows: [{ label, value, pct 0-100, text?, tone? }] }. A null pct draws an empty track. */
  Studio.tiles.barRows = function (props) {
    var rows = props.rows || [];
    if (!rows.length) return chartNote('chart-empty', NO_DATA);
    var shown = function (r) {
      return r.text != null ? r.text : (finite(r.value) ? r.value : '-');
    };
    var html = rows.map(function (r) {
      var pct = finite(r.pct) ? Math.min(100, Math.max(0, r.pct)) : 0;
      var text = shown(r);
      return '<div class="bar-row"><span class="bar-label">' + esc(r.label) + '</span>' +
        '<div class="bar-track" aria-hidden="true"><div class="bar-fill bar-tone-' + (r.tone || 'run') +
        '" style="width:' + pct + '%"></div></div><span class="bar-value">' + esc(text) + '</span></div>';
    }).join('');
    var words = rows.map(function (r) { return r.label + ' ' + shown(r); }).join(', ');
    return '<div class="chart-barrows" role="img" aria-label="' + esc(words) + '">' + html + '</div>';
  };

`;
