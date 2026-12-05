// Benchmarks view script.
import { summaryScript } from './summary.js';

export const benchmarksScript = summaryScript + String.raw`  // ─── View 4: Synthetic benchmarks ──────────────────────────────────────────
  var SCENARIOS = [
    { id: 'concurrency', label: 'Multi-Agent Concurrency' },
    { id: 'telemetry', label: 'Telemetry Engine' },
    { id: 'governor', label: 'Governor Invariants' },
    { id: 'verification', label: 'Gatekeeper' },
    { id: 'e2e_pipeline', label: 'E2E Lifecycle' }
  ];

  function renderBenchmarks() {
    return '<div class="bench">' + benchSummary() +
      Studio.ui.fold({ title: 'Speed tests', body: speedBody() }) + '</div>';
  }

  function speedBody() {
    var running = !!pipe.busy.bench;
    var runBtn = Studio.ui.button({ text: running ? 'Running…' : 'Run Benchmark', variant: 'primary',
      disabled: running, data: { name: 'act', value: 'bench-run' } });
    if (!pipe.loaded.benchmarks) return runBtn + '<div class="skeleton tall" aria-hidden="true"></div>';
    if (pipe.errors.benchmarks && !pipe.report) {
      return runBtn + '<p class="bench-error" role="alert">' + esc(pipe.errors.benchmarks) + '</p>' +
        '<button type="button" class="ui-btn ui-btn-outline ui-btn-sm" data-act="retry" data-key="benchmarks">Retry</button>';
    }
    var r = pipe.report;
    if (!r) {
      return runBtn + '<p class="not-run">' + (running ? 'Running benchmark matrix…' :
        'No benchmark report yet. Run the synthetic matrix to score all five pipeline scenarios.') + '</p>';
    }
    return runBtn + staleNote('benchmarks') + benchHero(r, running) +
      '<div class="scenario-grid">' + scenarioCards(r) + '</div>';
  }

  function benchHero(r, running) {
    var s = r.summary || {};
    var env = r.environment || {};
    var meta = [];
    if (r.timestamp) meta.push('Ran ' + esc(fmtDate(r.timestamp)));
    if (env.platform) meta.push(esc(env.platform + (env.arch ? ' ' + env.arch : '')));
    if (env.nodeVersion) meta.push('Node ' + esc(env.nodeVersion));
    if (env.cpuCount) meta.push(env.cpuCount + ' CPUs');
    var score = clampPct(s.score);
    return '<section class="card hero' + (running ? ' is-running' : '') + '" aria-labelledby="hero-h" aria-busy="' + running + '">' +
      '<div><h2 class="hero-title" id="hero-h">Average throughput</h2>' +
      '<div class="hero-value">' + num(Math.round(s.averageThroughputOpsPerSec || 0)) + '<span class="badge badge-accent">ops/sec</span></div>' +
      '<p class="hero-meta">' + meta.join(', ') + '</p></div>' +
      '<dl class="hero-stats">' +
        '<div><dt>Score</dt><dd class="' + (score < 100 ? 'text-danger' : '') + '">' + score + '%</dd></div>' +
        '<div><dt>Scenarios passed</dt><dd>' + num(s.passedScenarios) + '/' + num(s.totalScenarios) + '</dd></div>' +
        '<div><dt>Total duration</dt><dd>' + fmtMs(s.totalDurationMs) + '</dd></div>' +
        '<div><dt>Operations</dt><dd>' + num(s.totalOperations) + '</dd></div>' +
      '</dl></section>';
  }

  function scenarioCards(r) {
    var byId = {}, known = {};
    (r.scenarios || []).forEach(function (s) { byId[s.id] = s; });
    var cards = [], idle = [];
    SCENARIOS.forEach(function (meta) {
      known[meta.id] = true;
      if (byId[meta.id]) cards.push(scenarioCard(meta.label, byId[meta.id])); else idle.push(meta.label);
    });
    (r.scenarios || []).forEach(function (s) { if (!known[s.id]) cards.push(scenarioCard(s.name || s.id, s)); });
    if (idle.length) cards.push('<p class="muted not-run">Not run: ' + idle.map(esc).join(', ') + '.</p>');
    return cards.join('');
  }

  function scenarioCard(label, s) {
    var total = (s.assertionsPassed || 0) + (s.assertionsFailed || 0);
    var passed = s.status === 'passed';
    var score = total ? Math.round((s.assertionsPassed || 0) / total * 100) : (passed ? 100 : 0);
    var details = Object.keys(s.details || {}).slice(0, 4).map(function (k) {
      var v = s.details[k];
      // Lists (e.g. invariant names) get a full-width row of chips instead of a cramped value column.
      if (Array.isArray(v)) {
        return '<dt class="wide">' + esc(humanize(k)) + '</dt><dd class="wide">' + v.map(function (item) { return '<span class="chip">' + esc(detailValue(item)) + '</span>'; }).join('') + '</dd>';
      }
      return '<dt>' + esc(humanize(k)) + '</dt><dd>' + esc(detailValue(v)) + '</dd>';
    }).join('');
    var errors = (s.errors || []).length ? '<ul class="scenario-errors">' + s.errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>' : '';
    return '<article class="card scenario"><header class="scenario-head"><h3>' + esc(label) + '</h3>' +
      '<span class="badge badge-' + (passed ? 'success' : 'danger') + '">' + (passed ? 'Passed' : 'Failed') + '</span></header>' +
      (s.name && s.name !== label ? '<p class="scenario-sub">' + esc(s.name) + '</p>' : '') +
      '<div class="metrics"><div><span class="metric-v">' + score + '%</span><span class="metric-l">Score</span></div>' +
      '<div><span class="metric-v">' + fmtMs(s.durationMs) + '</span><span class="metric-l">Latency</span></div>' +
      '<div><span class="metric-v">' + num(Math.round(s.throughputOpsPerSec || 0)) + '</span><span class="metric-l">ops/sec</span></div></div>' +
      progressBar(score, 'sc-' + s.id, label + ' score', passed ? '' : 'danger') +
      (details ? '<dl class="details">' + details + '</dl>' : '') + errors + '</article>';
  }

  function runBenchmark() {
    if (pipe.busy.bench) return;
    pipe.busy.bench = true;
    repaint('benchmarks');
    postJson('/api/pipeline/benchmarks/run', {}).then(function (r) {
      if (r.report) { pipe.report = r.report; pipe.errors.benchmarks = null; pipe.loaded.benchmarks = true; }
      var s = r.report && r.report.summary;
      toast('Benchmark finished' + (s ? ': score ' + clampPct(s.score) + '%, ' + s.passedScenarios + '/' + s.totalScenarios + ' scenarios passed' : ''), 'ok');
    }, function (e) {
      toast('Benchmark run failed: ' + e.message);
    }).then(function () {
      pipe.busy.bench = false;
      repaint('benchmarks');
    });
  }

  Studio.registerPage('benchmarks', {
    deps: ['benchmarks'],
    onShow: function () { loadSummary(); },
    render: function () { return renderBenchmarks(); },
    actions: {
      'bench-run': function () { runBenchmark(); },
      'bsum-by': function (el) { bsum.by = el.getAttribute('data-pill'); loadSummary(); },
      'bsum-retry': function () { loadSummary(); },
      'bsum-models': function () { Studio.go('models'); }
    }
  });
`;
