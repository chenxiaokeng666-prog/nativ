// Right-panel chunk: Studio.right.actions, the handlers behind the decision card buttons.
export const needsActionsScript = String.raw`  // ─── Right panel: decision actions ──────────────────────────────────────────
  Studio.right = Studio.right || {};

  var ACT_DONE = { approve: ' approved', reject: ' rejected' };
  var ACT_REFETCH = ['planChanges', 'tasks', 'status', 'escalations'];

  // The mount sets Studio.right.repaint to its own painter; tests leave it empty.
  function actRepaint() { if (Studio.right.repaint) Studio.right.repaint(); }
  function actId(el) { return el.getAttribute('data-id'); }

  function actUi(key, fresh) {
    if (!pipe.planUi[key]) pipe.planUi[key] = fresh;
    return pipe.planUi[key];
  }
  function planUiOf(id) { return actUi(id, { confirm: null, busy: null, more: false }); }
  function lessonUiOf(id) { return actUi('lesson:' + id, { confirm: null, busy: null, more: false }); }
  function releaseUiOf(id) { return actUi('release:' + id, { confirm: null, busy: null }); }

  function asker(uiOf, decision) {
    return function (el) { uiOf(actId(el)).confirm = decision; actRepaint(); };
  }
  function canceller(uiOf) {
    return function (el) { uiOf(actId(el)).confirm = null; actRepaint(); };
  }
  function toggler(uiOf) {
    return function (el) {
      var ui = uiOf(actId(el));
      ui.more = !ui.more;
      actRepaint();
    };
  }

  function listItem(list, id) {
    return (list || []).filter(function (x) { return x.id === id; })[0] || null;
  }

  function confirmLesson(el) {
    var id = actId(el);
    var l = listItem(pipe.lessons, id);
    var ui = lessonUiOf(id);
    if (!l || ui.busy || !ui.confirm) return;
    var decision = ui.confirm;
    ui.busy = decision;
    actRepaint();
    postJson('/api/pipeline/learnings/decide', { id: id, decision: decision, seen: l.seen }).then(function () {
      pipe.lessons = pipe.lessons.filter(function (x) { return x.id !== id; });
      delete pipe.planUi['lesson:' + id];
      toast(id + ACT_DONE[decision], 'ok');
    }, function (e) {
      ui.busy = null;
      ui.confirm = null;
      toast(e.message || 'Could not decide ' + id);
    }).then(function () {
      return fetchPipeline(['lessons', 'digest']);
    });
  }

  function confirmRelease(el) {
    var id = actId(el);
    var ui = releaseUiOf(id);
    if (ui.busy || !ui.confirm) return;
    ui.busy = true;
    actRepaint();
    postJson('/api/pipeline/tasks/release', { taskId: id }).then(function () {
      delete pipe.planUi['release:' + id];
      toast(id + ' released', 'ok');
    }, function (e) {
      ui.busy = null;
      ui.confirm = null;
      toast(e.message || 'Could not release ' + id);
    }).then(function () {
      return fetchPipeline(ACT_REFETCH);
    });
  }

  function confirmPlan(el) {
    var id = actId(el);
    var c = listItem(pipe.planChanges, id);
    var ui = planUiOf(id);
    if (ui.busy || !ui.confirm) return;
    if (!c || !c.seen) {
      ui.confirm = null;
      actRepaint();
      toast(id + ' is no longer waiting here. Refresh and try again.');
      return;
    }
    var decision = ui.confirm;
    ui.busy = decision;
    actRepaint();
    postJson('/api/pipeline/plan-changes/decide', { id: id, decision: decision, seen: c.seen }).then(function () {
      pipe.planChanges = pipe.planChanges.filter(function (x) { return x.id !== id; });
      delete pipe.planUi[id];
      toast(id + ACT_DONE[decision], 'ok');
    }, function (e) {
      ui.busy = null;
      ui.confirm = null;
      toast(id + ' was not saved: ' + (e.message || 'the request failed'));
    }).then(function () {
      return fetchPipeline(ACT_REFETCH);
    });
  }

  function decideStyle(follow) {
    return function (el) {
      var rule = actId(el);
      postJson('/api/pipeline/style/decide', { rule: rule, follow: follow }).then(function () {
        toast(rule + ': follow ' + follow, 'ok');
      }, function (e) {
        toast(e.message || 'Could not decide ' + rule);
      }).then(function () { return fetchPipeline(['status']); });
    };
  }

  function forwardTask(name) {
    return function (el) { Studio.taskAction(name, actId(el)); };
  }

  function copyDecision(el) { copyText(el.getAttribute('data-cmd'), el); }

  Studio.right.actions = {
    'home-start': forwardTask('start'), 'home-proposal': forwardTask('proposal'), 'home-ask': forwardTask('ask'),
    'home-copy-style': copyDecision,
    'home-plan-ask-approve': asker(planUiOf, 'approve'), 'home-plan-ask-reject': asker(planUiOf, 'reject'),
    'home-plan-cancel': canceller(planUiOf), 'home-plan-confirm': confirmPlan, 'home-plan-more': toggler(planUiOf),
    'home-lesson-ask-approve': asker(lessonUiOf, 'approve'), 'home-lesson-ask-reject': asker(lessonUiOf, 'reject'),
    'home-lesson-cancel': canceller(lessonUiOf), 'home-lesson-confirm': confirmLesson,
    'home-lesson-more': toggler(lessonUiOf),
    'home-release-ask': asker(releaseUiOf, true), 'home-release-cancel': canceller(releaseUiOf),
    'home-release-confirm': confirmRelease,
    'home-style-nativ': decideStyle('nativ'), 'home-style-codebase': decideStyle('codebase')
  };

`;
