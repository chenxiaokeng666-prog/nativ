// Pure sidebar markup: one flat list in the canvas order, the Ctrl K hint and Customize home.
export const sidebarViewScript = String.raw`  // ─── Sidebar markup (pure) ──────────────────────────────────────────────────
  // [page id, label, line icon]. Older pages stay reachable by link and palette, not listed here.
  var NAV_ITEMS = [
    ['home', 'Mission Control', 'board'], ['agents', 'Agents', 'team'], ['tasks', 'Tasks', 'tasks'],
    ['review', 'Review', 'check'], ['benchmarks', 'Benchmarks', 'chart'],
    ['transcripts', 'Transcripts', 'chat'], ['models', 'Models & providers', 'chip']
  ];

  /** Live agents include the main session; idle ones do not count. */
  Studio.liveCount = function (agents) {
    return (agents || []).filter(function (a) { return a.state !== 'idle'; }).length;
  };

  function navLabel(id, label, counts) {
    if (id === 'agents' && counts.live) return label + ', ' + counts.live + ' live';
    if (id === 'review' && counts.review) return label + ', ' + counts.review + ' waiting';
    if (id === 'models') return 'Models and providers';
    return label;
  }

  function navCount(id, counts) {
    if (id === 'agents' && counts.live) {
      return '<span class="nav-text nav-live" data-fact="live-agents">' + counts.live + ' live</span>';
    }
    if (id === 'review' && counts.review) {
      return '<span class="nav-text nav-pill" data-fact="review-count">' + counts.review + '</span>';
    }
    return '';
  }

  /** env = { model, view, liveCount }. */
  Studio.sidebarHtml = function (env) {
    var counts = { live: env.liveCount || 0, review: env.model && env.model.reviewUnread ? env.model.reviewUnread : 0 };
    var items = NAV_ITEMS.map(function (n) {
      var label = navLabel(n[0], n[1], counts);
      return '<button type="button" class="nav-item" data-go="' + esc(n[0]) + '"' +
        (env.view === n[0] ? ' aria-current="page"' : '') +
        ' aria-label="' + esc(label) + '" title="' + esc(label) + '">' + ui.line(n[2], 18) +
        '<span class="nav-text nav-grow">' + esc(n[1]) + '</span>' + navCount(n[0], counts) + '</button>';
    }).join('');
    var foot = '<div class="nav-foot">' +
      '<button type="button" class="nav-hint" data-palette="open" aria-label="Open the command palette">' +
      '<span class="nav-text">Ctrl K to jump anywhere</span></button>' +
      '<button type="button" class="nav-item nav-custom" data-customize="home"' +
      ' aria-label="Customize home" title="Customize home">' + ui.line('sliders', 16) +
      '<span class="nav-text">Customize home</span></button></div>';
    return '<nav class="nav" aria-label="Studio">' + items + foot + '</nav>';
  };

`;
