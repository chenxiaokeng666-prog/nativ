// Worktrees tab of the Tasks page. Read only: the project manager merges, so no merge button.
export const tasksWorktreesScript = String.raw`  var wtView = { rows: null, error: '', base: '' };
  var WT_STATE = { working: 'Working', checking: 'Checking', ready: 'Ready to merge' };

  var WT_INK = { working: '--run', checking: '--warn', ready: '--ok' };

  function wtAgent(w) {
    var model = [w.provider, w.model].filter(Boolean).join(' ');
    return [w.agent || 'agent', model || 'model not set'].join(' · ');
  }

  function wtAhead(w) {
    if (w.state === 'ready' && !w.aheadOfDev) return 'verified';
    return w.aheadOfDev + (w.aheadOfDev === 1 ? ' commit' : ' commits') + ' ahead of ' + wtView.base;
  }

  // A copy with no task in the plan opens its Changes view by branch.
  function wtAction(w) {
    var esc = Studio.ui.esc;
    var btn = '<button type="button" class="ui-btn ui-btn-sm ui-btn-outline" data-act="';
    if (!w.taskId) {
      return btn + 'wt-diff" data-key="' + esc(w.branch) + '">Details</button>';
    }
    var live = w.state !== 'ready';
    return btn + (live ? 'tasks-wt-log' : 'tasks-wt-open') + '" data-tid="' + esc(w.taskId) + '">' +
      (live ? 'Transcript' : 'Details') + '</button>';
  }

  function wtCard(w) {
    var esc = Studio.ui.esc;
    var files = w.filesChanged + (w.filesChanged === 1 ? ' file changed' : ' files changed');
    return '<div class="wt-card"><div class="wt-who"><div class="wt-branch">' + esc(w.branch) + '</div>' +
      '<div class="wt-sub">' + esc(wtAgent(w)) + '</div></div>' +
      '<div><div class="wt-files">' + esc(files) + '</div><div class="wt-sub">' + esc(wtAhead(w)) + '</div></div>' +
      '<div class="wt-state" style="color: var(' + (WT_INK[w.state] || '--fg-2') + ')">● ' +
      esc(WT_STATE[w.state] || w.state) + '</div>' + wtAction(w) + '</div>';
  }

  function wtIntro(n) {
    var word = n === 1 ? '1 task is' : n + ' tasks are';
    return '<p class="wt-intro">' + word + ' running side by side, each in its own copy of the code. ' +
      'The project manager merges a copy into <code>' + Studio.ui.esc(wtView.base) + '</code> once it is verified.</p>';
  }

  function renderWorktreesTab() {
    var esc = Studio.ui.esc;
    if (wtView.error && !wtView.rows) {
      return '<p class="bad" role="alert">' + esc(wtView.error) + '</p>' +
        '<button type="button" class="btn" data-act="tasks-wt-retry">Retry</button>';
    }
    if (!wtView.rows) return '<div class="skeleton"></div>';
    if (!wtView.rows.length) {
      return '<div class="tempty"><p>No task is running in its own copy of the code right now.</p></div>';
    }
    return '<section class="wt-list" aria-label="Worktrees">' + wtIntro(wtView.rows.length) +
      wtView.rows.map(wtCard).join('') + '</section>';
  }

  function loadWorktreesTab() {
    return api('/api/pipeline/worktrees').then(function (body) {
      var list = Array.isArray(body.worktrees) ? body.worktrees : [];
      wtView.rows = list.filter(function (w) { return w.isAgentWorktree; });
      wtView.base = body.baseBranch;
      wtView.error = '';
    }, function (e) {
      wtView.error = e.message || 'Request failed';
    }).then(function () { Studio.repaint('tasks'); });
  }

`;
