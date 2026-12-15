// Review page: "Code to review", the active milestone's changed files ranked by risk (GET /api/pipeline/risk).
// The ranking is the same as `nativ risk`; this script only shows it and opens a file's task diff.
export const reviewRiskScript = String.raw`
  var RISK_URL = '/api/pipeline/risk';
  var RISK_LEVEL = { high: 'High', medium: 'Medium', low: 'Low' };
  var RISK_REASONS_SHOWN = 2;
  var risk = { body: null, error: null, loading: false, showLow: false, open: {}, seq: 0 };

  function loadRisk() {
    if (typeof api !== 'function') return;
    var seq = ++risk.seq;
    risk.loading = true;
    Studio.repaint('review');
    api(RISK_URL).then(function (body) {
      if (seq !== risk.seq) return;
      risk.body = body;
      risk.error = null;
    }, function (e) {
      if (seq !== risk.seq) return;
      risk.error = e.message || 'The ranking could not be loaded.';
    }).then(function () {
      if (seq !== risk.seq) return;
      risk.loading = false;
      Studio.repaint('review');
    });
  }
  Studio.reviewRisk = { load: loadRisk, state: risk };

  function riskLines(f) {
    if (typeof f.added !== 'number') return '';
    return '<span class="rk-lines"><span class="rk-add">+' + f.added + '</span> <span class="rk-del">-' + f.removed + '</span></span>';
  }

  function riskReasons(f) {
    var open = !!risk.open[f.path];
    var shown = open ? f.reasons : f.reasons.slice(0, RISK_REASONS_SHOWN);
    var items = shown.map(function (r) {
      return '<li><span class="rk-pts">+' + r.weight + '</span>' + esc(r.text) + '</li>';
    }).join('');
    var more = f.reasons.length - RISK_REASONS_SHOWN;
    var toggleBtn = more > 0 ? '<button type="button" class="rk-more" data-act="rk-reasons" data-path="' + esc(f.path) +
      '" aria-expanded="' + open + '">' + (open ? 'Show fewer' : more + ' more reason' + (more === 1 ? '' : 's')) + '</button>' : '';
    return (items ? '<ul class="rk-why">' + items + '</ul>' : '') + toggleBtn;
  }

  function riskRow(f) {
    var task = f.tasks[0];
    var diff = task ? '<button type="button" class="ui-btn ui-btn-outline" data-act="rk-diff" data-rk-task="' + esc(task) +
      '" aria-label="Open the diff of ' + esc(task) + ' for ' + esc(f.path) + '">Diff</button>' : '';
    return '<div class="rv-item rk-item" data-risk="' + esc(f.level) + '" data-path="' + esc(f.path) + '">' +
      '<div class="rv-row rk-row"><span class="rv-tag rk-tag rk-' + esc(f.level) + '" title="Score ' + f.score + '">' +
      RISK_LEVEL[f.level] + ' · ' + f.score + '</span>' +
      '<div class="rv-body"><div class="rv-text rk-path">' + esc(f.path) + ' ' + riskLines(f) + '</div>' +
      '<div class="rv-from">' + (f.tasks.length ? esc(f.tasks.join(', ')) : 'no listed task') + '</div>' +
      riskReasons(f) + '</div>' + diff + '</div></div>';
  }

  function riskSub(b) {
    var scope = b.ids.length ? b.ids.join(', ') : 'the active milestone';
    return 'Changed files in ' + esc(scope) + ', riskiest first. Scores come from what nativ recorded and the file path; ' +
      'no model is asked.';
  }

  function riskHead(b, count) {
    var refresh = '<button type="button" class="ui-btn ui-btn-outline" data-act="rk-refresh"' +
      (risk.loading ? ' disabled' : '') + '>' + (risk.loading ? 'Ranking…' : 'Refresh') + '</button>';
    var counts = b ? ' · ' + b.summary.high + ' high, ' + b.summary.medium + ' medium' : '';
    return '<div class="rv-ghead"><div class="rv-gtext"><h2>Code to review' + (b ? ' · ' + count : '') + counts + '</h2>' +
      '<div class="rv-gsub">' + (b ? riskSub(b) : 'Changed files ranked by risk.') + '</div></div>' + refresh + '</div>';
  }

  /** The "Code to review" group; nothing until a ranking with files or an error arrives. */
  function riskGroup() {
    var b = risk.body;
    if (risk.error && !b) {
      return '<section class="rv-group" data-group="risk">' + riskHead(null, 0) +
        '<div class="rv-empty">Could not rank the changed files: ' + esc(risk.error) + '</div></section>';
    }
    if (!b || !b.files || !b.files.length) return '';
    var flagged = b.files.filter(function (f) { return f.level !== 'low'; });
    var low = b.files.length - flagged.length;
    var rows = (risk.showLow ? b.files : flagged).map(riskRow).join('');
    var lowBtn = low ? '<button type="button" class="rk-more" data-act="rk-low" aria-expanded="' + risk.showLow + '">' +
      (risk.showLow ? 'Hide' : 'Show') + ' ' + low + ' low-risk file' + (low === 1 ? '' : 's') + '</button>' : '';
    var none = flagged.length || risk.showLow ? '' : '<div class="rv-empty">No high or medium risk files.</div>';
    var stale = risk.error ? '<div class="rv-empty">Showing the last ranking: ' + esc(risk.error) + '</div>' : '';
    return '<section class="rv-group" data-group="risk">' + riskHead(b, flagged.length) + stale + rows + none +
      (lowBtn ? '<div class="rk-foot">' + lowBtn + '</div>' : '') + '</section>';
  }

  var riskActions = {
    'rk-refresh': function () { loadRisk(); },
    'rk-low': function () { risk.showLow = !risk.showLow; Studio.repaint('review'); },
    'rk-reasons': function (el) {
      var p = el.getAttribute('data-path');
      risk.open[p] = !risk.open[p];
      Studio.repaint('review');
    },
    'rk-diff': function (el) {
      var task = el.getAttribute('data-rk-task');
      if (task && typeof openConsole === 'function') openConsole(task, false, 'diff');
    }
  };
`;
