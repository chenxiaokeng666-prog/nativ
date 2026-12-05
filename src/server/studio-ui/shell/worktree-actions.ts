// "Copy of the code" block of the task drawer: View changes, Merge and Remove for one worktree.
export const worktreeActionsScript = String.raw`  // ─── Worktree actions in the drawer ────────────────────────────────────────
  function wtFind(ref) {
    var key = ref && ref.id ? ref.id : ref;
    var found = null;
    (pipe.worktrees || []).some(function (w) {
      if (w.isAgentWorktree && (w.taskId === key || w.branch === key)) { found = w; return true; }
      return false;
    });
    return found;
  }

  function wtFacts(w) {
    var files = w.changedFiles != null ? w.changedFiles : w.files;
    var ahead = w.aheadOfDev;
    return '<dl class="kv"><dt>Branch</dt><dd><span class="mono">' + esc(w.branch) + '</span></dd>' +
      '<dt>Files changed</dt><dd class="num">' + (files != null ? esc(String(files)) : '-') + '</dd>' +
      '<dt>Commits ahead</dt><dd class="num">' + (ahead != null ? esc(String(ahead)) : '-') + '</dd></dl>';
  }

  function wtButtons(w) {
    var key = esc(w.taskId || w.branch);
    var task = w.taskId ? taskById(w.taskId) : null;
    var status = w.taskStatus || (task && task.status);
    var canMerge = w.mergeEligible != null ? !!w.mergeEligible : status === 'completed';
    var why = w.mergeBlockedReason || 'Available once the task is completed';
    var out = '<button type="button" class="btn small" data-act="wt-diff" data-key="' + key +
      '" aria-label="Inspect diff for ' + key + '">View changes</button>';
    if (!Studio.hasKey()) return out;
    return out + '<button type="button" class="btn small primary" data-act="wt-merge" data-key="' + key +
      '" aria-label="Merge ' + key + ' to main"' + (canMerge ? '' : ' disabled title="' + esc(why) + '"') +
      '>Merge</button><button type="button" class="btn small danger" data-act="wt-remove" data-key="' + key +
      '" aria-label="Delete workspace for ' + key + '">Remove</button>';
  }

  /** Takes a task or a branch name; returns the block, or '' when there is no worktree. */
  Studio.worktreeActions = function (ref) {
    var w = wtFind(ref);
    if (!w) return '';
    var busy = pipe.busy['wt:' + w.taskId];
    var acts = busy
      ? '<button type="button" class="btn small" disabled><span class="spinner" aria-hidden="true"></span>' +
        (busy === 'merge' ? 'Merging...' : 'Deleting...') + '</button>'
      : wtButtons(w);
    return '<div class="wt-block"><div class="dlabel">Copy of the code</div>' + wtFacts(w) +
      '<div class="chips">' + acts + '</div></div>';
  };

  function runDrawerWorktree(action, taskId) {
    var key = 'wt:' + taskId;
    if (pipe.busy[key]) return;
    pipe.busy[key] = action;
    refreshDetail();
    postJson('/api/pipeline/worktrees/action', { action: action, taskId: taskId }).then(function (r) {
      toast(r.message || (action === 'merge' ? 'Merged workspace for ' : 'Deleted workspace for ') + taskId, 'ok');
    }, function (e) {
      toast((action === 'merge' ? 'Merge rejected for ' : 'Could not delete workspace for ') + taskId + ': ' + e.message);
    }).then(function () {
      delete pipe.busy[key];
      return fetchPipeline(['worktrees', 'tasks', 'status']);
    });
  }

  function confirmDrawerWorktree(action, key) {
    var w = wtFind(key);
    var taskId = w && w.taskId ? w.taskId : key;
    var branch = w ? w.branch : 'agent/task-' + taskId;
    if (action === 'merge') {
      confirmDialog({
        title: 'Merge to Main',
        body: 'Merge ' + branch + ' into the main workspace? Automated tests will run first and reject the merge if tests fail.',
        confirmLabel: 'Merge to Main'
      }, function () { runDrawerWorktree('merge', taskId); });
      return;
    }
    confirmDialog({
      title: 'Delete workspace',
      body: 'Remove the workspace folder for ' + taskId + ' and delete branch ' + branch + '? Uncommitted work will be removed.',
      confirmLabel: 'Delete Workspace',
      danger: true
    }, function () { runDrawerWorktree('remove', taskId); });
  }

  Studio.worktreeAct = function (name, key) {
    if (name === 'wt-diff') openConsole(key, false, 'diff');
    else if (!Studio.hasKey()) toast('Needs the session key.');
    else if (name === 'wt-merge') confirmDrawerWorktree('merge', key);
    else if (name === 'wt-remove') confirmDrawerWorktree('remove', key);
  };

`;
