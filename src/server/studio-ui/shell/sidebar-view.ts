// Pure sidebar markup: grouped navigation with badges, and the workspace footer.
export const sidebarViewScript = String.raw`  // ─── Sidebar markup (pure) ──────────────────────────────────────────────────
  var NAV_GROUPS = [['now', 'Now'], ['project', 'Project'], ['system', 'System']];

  // Sliders icon: 24-unit stroke drawing, unlike the filled 256-unit set.
  var SLIDERS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
    '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>';

  function navBadges(env) {
    var badges = {}, model = env.model;
    if (model && model.needsYou.length) badges.home = ['warn', model.needsYou.length];
    var ready = model ? model.tasks.filter(Studio.status.isReady).length : 0;
    var active = model ? model.running.length + ready : 0;
    if (active) badges.tasks = [model.running.length ? 'run' : '', active];
    if (env.worktreeCount != null) badges.worktrees = ['', env.worktreeCount];
    if (model && model.reviewUnread) badges.review = ['', model.reviewUnread];
    return badges;
  }

  /** env = { model, view, worktreeCount }. */
  Studio.sidebarHtml = function (env) {
    var badges = navBadges(env);
    var item = function (p) {
      var b = badges[p.id];
      return '<button type="button" class="nav-item" data-go="' + esc(p.id) + '"' +
        (env.view === p.id ? ' aria-current="page"' : '') +
        ' aria-label="' + esc(p.label) + '" title="' + esc(p.label) + '"' + '>' + ui.svg(p.icon) +
        '<span class="nav-text">' + esc(p.label) + '</span>' +
        (b ? '<span class="nav-badge' + (b[0] ? ' ' + b[0] : '') + '">' + esc(b[1]) + '</span>' : '') + '</button>';
    };
    var groups = NAV_GROUPS.map(function (g) {
      var items = Studio.order.filter(function (p) { return p.group === g[0] && p.nav !== false; });
      if (!items.length) return '';
      return '<div class="nav-group"><div class="nav-glabel">' + g[1] + '</div>' + items.map(item).join('') + '</div>';
    }).join('');
    var foot = '<div class="nav-hint">Ctrl K to jump anywhere</div>' +
      '<button type="button" class="nav-hint" data-customize="home"' +
      ' aria-label="Customize home" title="Customize home">' + SLIDERS_ICON +
      '<span class="nav-text">Customize home</span></button>';
    return '<nav class="nav" aria-label="Studio">' + groups + foot + '</nav>';
  };

  /** env = { root, branch }. */
  Studio.sideFootHtml = function (env) {
    return '<span>Workspace</span><span class="mono" id="sb-root" title="' + esc(env.root || '') + '">' +
      esc(env.root || '-') + '</span><span>branch <span class="mono" id="sb-branch-name">' + esc(env.branch || '-') + '</span></span>';
  };

`;
