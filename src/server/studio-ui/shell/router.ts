// Routing, shell-wide click handling, theme toggle and live timers.
export const routerScript = String.raw`  // ─── Router and shell-wide events ──────────────────────────────────────────
  // Old hashes land on their new screen once it exists, else on Home.
  var MOVED_HASHES = {
    activity: 'transcripts', team: 'agents', scorecard: 'benchmarks', flow: 'home', worktrees: 'home'
  };
  var baseResolve = Studio.resolveHash;
  Studio.resolveHash = function (hash, ids) {
    var h = String(hash || '').replace(/^#/, '');
    var target = MOVED_HASHES[h];
    if (!target || ids.indexOf(h) !== -1) return baseResolve(hash, ids);
    return ids.indexOf(target) !== -1 ? target : 'home';
  };

  function pageIds() { return Studio.order.map(function (p) { return p.id; }); }

  function setView(view) {
    Studio.state.view = view;
    Studio.order.forEach(function (p) {
      var el = $('panel-' + p.id);
      if (el) el.hidden = p.id !== view;
      if (p.id === view) $('crumb-view').textContent = p.label;
    });
    var stale = location.hash !== '#' + view;
    if (stale && window.history && history.replaceState) history.replaceState(null, '', '#' + view);
    paintChrome();
    var def = Studio.pages[view];
    if (def && def.onShow) def.onShow();
    paintPage(view);
  }

  Studio.go = function (view, opts) {
    opts = opts || {};
    if (!Studio.pages[view]) return;
    var S = Studio.state;
    if (!opts.keepDetail) closeDetail(true);
    if (opts.milestoneId) S.milestoneId = opts.milestoneId;
    S.focusTaskId = opts.focusTaskId || null;
    setView(view);
    if (opts.scroll !== false) window.scrollTo(0, 0);
  };

  window.addEventListener('hashchange', function () {
    var v = Studio.resolveHash(location.hash, pageIds());
    if (v !== Studio.state.view) Studio.go(v);
  });

  function currentActions() {
    var def = Studio.pages[Studio.state.view];
    return (def && def.actions) || {};
  }

  $('main').addEventListener('click', function (e) {
    var t = e.target;
    var task = t.closest('[data-task]');
    if (task) { openDetail(task.getAttribute('data-task')); return; }
    var go = t.closest('[data-go]');
    if (go) { Studio.go(go.getAttribute('data-go')); return; }
    var ms = t.closest('[data-ms]');
    if (ms) { Studio.go('tasks', { milestoneId: ms.getAttribute('data-ms') }); return; }
    var act = t.closest('[data-act]');
    if (!act || act.disabled) return;
    var name = act.getAttribute('data-act');
    var handler = currentActions()[name];
    if (handler) handler(act, pageCtx($('panel-' + Studio.state.view)));
    else if (name === 'retry' && PIPE_PATHS[act.getAttribute('data-key')]) fetchPipeline([act.getAttribute('data-key')]);
  });
  $('side-nav').addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) Studio.go(go.getAttribute('data-go'));
    if (e.target.closest('[data-customize]')) Studio.go('customize');
  });

  $('main').addEventListener('change', function (e) {
    if (!e.target.hasAttribute || !e.target.hasAttribute('data-ms-select')) return;
    Studio.state.milestoneId = e.target.value;
    Studio.state.focusTaskId = null;
    repaintFor(null);
  });

  $('banner-retry').addEventListener('click', function () {
    fetchPipeline(ALL_PARTS);
    connectEvents();
  });

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('nativ-studio:theme', theme); } catch (e) { /* private mode */ }
  }
  // The saved value is light or dark; no saved value means the system setting.
  Studio.theme = function () {
    var saved = null;
    try { saved = localStorage.getItem('nativ-studio:theme'); } catch (e) { /* private mode */ }
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  };
  Studio.setTheme = function (mode) {
    if (mode !== 'system') { applyTheme(mode); return; }
    document.documentElement.removeAttribute('data-theme');
    try { localStorage.removeItem('nativ-studio:theme'); } catch (e) { /* private mode */ }
  };
  $('btn-theme').addEventListener('click', function () {
    var root = document.documentElement;
    var dark = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
    var cur = root.getAttribute('data-theme') || (dark ? 'dark' : 'light');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // Live timers: any element with data-since counts up from that moment.
  setInterval(function () {
    var now = Studio.now();
    document.querySelectorAll('[data-since]').forEach(function (el) {
      el.textContent = fmt.dur(now - Number(el.getAttribute('data-since')));
    });
  }, 1000);

  // Active milestone: the one with running tasks, else the highest-index one.
  Studio.activeMilestone = function (model) {
    var list = (model && model.milestones) || [];
    var run = list.filter(function (m) {
      return m.tasks.some(function (t) { return t.status === 'in_progress'; });
    });
    var pool = run.length ? run : list;
    return pool.length ? pool[pool.length - 1] : null;
  };

  var autoNavDone = false;
  Studio.autoNav = function () {
    if (autoNavDone || !pipe.loaded.tasks || !Studio.model) return;
    var ms = Studio.activeMilestone(Studio.model);
    if (!ms) return;
    autoNavDone = true;
    var S = Studio.state;
    var opts = { milestoneId: ms.id, keepDetail: true, scroll: false };
    if (!S.view) Studio.go('tasks', opts);
    else { S.milestoneId = ms.id; paintPage(S.view); }
    var el = document.querySelector('[data-milestone="' + cssEsc(ms.id) + '"], [data-ms-group="' + cssEsc(ms.id) + '"]');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' });
  };
  if (typeof Studio.onPaint === 'function') { Studio.onPaint(function () { Studio.autoNav(); }); }

  Studio.api = api;
  Studio.postJson = postJson;
  Studio.toast = function (message, kind) { toast(message, kind); };

`;
