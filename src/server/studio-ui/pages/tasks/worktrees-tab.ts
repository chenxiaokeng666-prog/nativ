// Worktrees tab of the Tasks page. Read only: the project manager merges, so no merge button.
export const tasksWorktreesScript = String.raw`  var wtView = { rows: null, error: '' };
  var WT_STATE = { working: 'Working', checking: 'Checking', ready: 'Ready to merge' };

  function wtAgent(w) {
    var who = Studio.tiles.agentRow({ name: w.agent || 'agent', provider: w.provider || 'provider unknown',
      model: w.model || 'model not set' });
    return who;
  }

  function wtAhead(w) {
    if (w.state === 'ready' && !w.aheadOfDev) return 'verified';
    return w.aheadOfDev + (w.aheadOfDev === 1 ? ' commit ahead' : ' commits ahead');
  }

  function wtAction(w) {
    var id = Studio.ui.esc(w.taskId);
    if (w.state === 'ready') {
      return '<button type="button" class="btn small" data-act="tasks-wt-open" data-tid="' + id + '">Details</button>';
    }
    return '<button type="button" class="btn small" data-act="tasks-wt-log" data-tid="' + id + '">Transcript</button>';
  }

  function wtRow(w) {
    var esc = Studio.ui.esc;
    return '<tr class="wt-row"><td><code>' + esc(w.branch) + '</code></td><td>' + wtAgent(w) + '</td>' +
      '<td>' + esc(String(w.filesChanged)) + ' files</td><td>' + esc(wtAhead(w)) + '</td>' +
      '<td>' + esc(WT_STATE[w.state] || w.state) + '</td><td>' + wtAction(w) + '</td></tr>';
  }

  function wtIntro(n) {
    var word = n === 1 ? '1 task is' : n + ' tasks are';
    return '<p class="wt-intro">' + word + ' running side by side, each in its own copy of the code. ' +
      'The project manager merges a copy into dev once it is verified.</p>';
  }

  function renderWorktreesTab() {
    var esc = Studio.ui.esc;
    if (wtView.error && !wtView.rows) {
      return '<p class="bad" role="alert">' + esc(wtView.error) + '</p>' +
        '<button type="button" class="btn" data-act="tasks-wt-retry">Retry</button>';
    }
    if (!wtView.rows) return '<div class="skeleton"></div>';
    if (!wtView.rows.length) return '<div class="tempty"><p>No worktrees open.</p></div>';
    return wtIntro(wtView.rows.length) + '<div class="scroll-x"><table class="wt-table"><thead><tr>' +
      '<th scope="col">Branch</th><th scope="col">Agent and model</th><th scope="col">Files changed</th>' +
      '<th scope="col">Commits</th><th scope="col">State</th><th scope="col">Action</th></tr></thead><tbody>' +
      wtView.rows.map(wtRow).join('') + '</tbody></table></div>';
  }

  function loadWorktreesTab() {
    return api('/api/pipeline/worktrees').then(function (body) {
      var list = Array.isArray(body.worktrees) ? body.worktrees : [];
      wtView.rows = list.filter(function (w) { return w.isAgentWorktree && w.taskId; });
      wtView.error = '';
    }, function (e) {
      wtView.error = e.message || 'Request failed';
    }).then(function () { Studio.repaint('tasks'); });
  }

`;
