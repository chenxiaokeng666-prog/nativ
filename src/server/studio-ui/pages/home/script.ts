// Home page client script: one pure render from the shared model, sections stacked top to bottom.
export const homeScript = String.raw`  var esc = Studio.ui.esc;
  var UP_NEXT_CAP = 6;
  var ACTIVITY_CAP = 8;

  function head() {
    return '<div class="page-head"><h1>Home</h1></div>';
  }

  function section(key, title, right, body) {
    return '<section class="home-sec" data-sec="' + key + '"><div class="sec-head"><h2>' + esc(title) +
      '</h2>' + (right || '') + '</div>' + body + '</section>';
  }
  function rightText(text) { return '<span class="right">' + esc(text) + '</span>'; }

  function actBtn(act, id, label, busy, cls) {
    var on = busy === act.slice(5);
    return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-act="' + act +
      '" data-id="' + esc(id) + '"' + (busy ? ' disabled' : '') + '>' +
      (on ? '<span class="spinner" aria-hidden="true"></span>' : '') + esc(label) + '</button>';
  }

  function needReason(item) {
    var t = item.task;
    if (t.status === 'blocked') return t.reason || 'Paused after 3 attempts.';
    var e = item.escalation || {};
    return e.reason || e.summary || e.details || 'Needs your decision.';
  }

  function needActions(item) {
    var t = item.task;
    var busy = Studio.busyAction ? Studio.busyAction(t.id) : null;
    var stuck = t.status === 'blocked';
    var out = '<button type="button" class="btn" data-task="' + esc(t.id) + '">' +
      (stuck ? 'See what failed' : 'Open task') + '</button>';
    if (stuck) out += actBtn('home-start', t.id, 'Try again', busy);
    if (item.hasProposal) out += actBtn('home-proposal', t.id, 'Review proposal', busy, 'primary');
    else if (item.escalation) out += actBtn('home-ask', t.id, 'Ask the architect', busy, 'primary');
    return out;
  }

  // The copied command stops before the choice: the human types nativ or codebase.
  function copyCommand(command) { return String(command).replace(/nativ\|codebase$/, ''); }

  // The page also renders without the pipeline state, as in the pure tests.
  function hasKey() { return typeof pipe !== 'undefined' && !!pipe.session && pipe.session.human === true; }
  function planList() { return typeof pipe !== 'undefined' ? pipe.planChanges || [] : []; }
  function lessonList() { return typeof pipe !== 'undefined' ? pipe.lessons || [] : []; }

  function styleCopy(item) {
    return '<span class="copy-wrap"><span class="tooltip">Copied!</span>' +
      '<button type="button" class="btn" data-act="home-copy-style" data-cmd="' +
      esc(copyCommand(item.command)) + '">Copy</button></span>';
  }

  function styleKeyed(item) {
    var id = esc(item.rule);
    return '<button type="button" class="btn primary" data-act="home-style-nativ" data-id="' + id +
      '">Follow nativ</button><button type="button" class="btn" data-act="home-style-codebase" data-id="' +
      id + '">Follow codebase</button>';
  }

  function styleItem(item) {
    var files = item.count === 1 ? 'file' : 'files';
    return '<div class="need" data-need="' + esc(item.key) + '"><div class="body">' +
      '<div class="l1"><b>Code style decision</b><span class="mono">' + esc(item.rule) + '</span></div>' +
      '<span class="why">Code style: ' + esc(item.title) + ', ' + item.count + ' ' + files + '</span>' +
      '<code class="mono cmd">' + esc(item.command) + '</code></div>' +
      '<div class="acts">' + (hasKey() ? styleKeyed(item) : styleCopy(item)) + '</div></div>';
  }

  // ─── Plan change rows (ui_specs.md#plan-change-rows) ───
  var REASON_LONG = 110;
  var CLAMP = 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden';
  var DECISION_WORD = { approve: 'Approve', reject: 'Reject' };
  var DECISION_BUSY = { approve: 'Approving...', reject: 'Rejecting...' };
  var DECISION_DONE = { approve: ' approved', reject: ' rejected' };

  function planUi(id) {
    if (!pipe.planUi[id]) pipe.planUi[id] = { confirm: null, busy: null, more: false };
    return pipe.planUi[id];
  }

  function planWords(c) {
    var b = c.change || {};
    var id = c.taskId;
    if (b.drop) return 'Drop ' + id + (b.drop.replacedBy ? ', replaced by ' + b.drop.replacedBy : '');
    var parts = [];
    if ((b.addDependencies || []).length) parts.push('add ' + b.addDependencies.join(', '));
    if ((b.removeDependencies || []).length) parts.push('remove ' + b.removeDependencies.join(', '));
    if (b.release && !parts.length && b.notes == null) return 'Release ' + id;
    if (b.release) parts.push('release');
    if (b.notes != null) parts.push('new notes');
    return id + ': ' + parts.join(', ');
  }

  function planEffects(c) {
    var list = (c.effects && c.effects.rewired) || [];
    return list.map(function (r) {
      return '<span class="why">' + esc(r.taskId + ' will wait on ' + r.to + ' instead of ' + r.from) + '</span>';
    }).join('');
  }

  function planReason(c, ui) {
    var text = String(c.reason || '');
    var clamp = ui.more ? '' : ' style="' + CLAMP + '"';
    var long = text.length > REASON_LONG;
    return '<span class="why"' + clamp + '>' + esc(text) + '</span>' + (long ?
      '<button type="button" class="btn link" data-act="home-plan-more" data-id="' + esc(c.id) + '">' +
      (ui.more ? 'Show less' : 'Show more') + '</button>' : '');
  }

  // Without a key the owner opens the Studio from a terminal, where deciding works.
  var STUDIO_COMMAND = 'nativ studio';

  function noKey() {
    var cmd = STUDIO_COMMAND;
    return '<code class="mono cmd">' + esc(cmd) + '</code>' +
      '<span class="copy-wrap"><span class="tooltip">Copied!</span>' +
      '<button type="button" class="btn" data-act="home-copy-style" data-cmd="' + esc(cmd) + '">Copy</button></span>' +
      '<span class="why">Open Studio from your terminal to decide here.</span>';
  }

  function planBtn(act, c, label, cls, disabled) {
    return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-act="' + act + '" data-id="' +
      esc(c.id) + '"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
  }

  // Approve and Reject with inline confirm; shared by plan change and lesson rows.
  function planKeyed(c, ui, acts) {
    var failed = !!(c.check && c.check.ok === false);
    var act = acts || { ask: 'home-plan-ask-', confirm: 'home-plan-confirm', cancel: 'home-plan-cancel' };
    if (ui.busy) {
      var a = ui.busy === 'approve' ? DECISION_BUSY.approve : 'Approve';
      var r = ui.busy === 'reject' ? DECISION_BUSY.reject : 'Reject';
      return planBtn(act.ask + 'approve', c, a, 'primary', true) + planBtn(act.ask + 'reject', c, r, '', true);
    }
    if (ui.confirm) {
      return '<span class="why">' + esc(DECISION_WORD[ui.confirm] + ' ' + c.id + '?') + '</span>' +
        planBtn(act.confirm, c, 'Confirm', 'primary') + planBtn(act.cancel, c, 'Cancel', '');
    }
    return planBtn(act.ask + 'approve', c, 'Approve', 'primary', failed) +
      planBtn(act.ask + 'reject', c, 'Reject', '');
  }

  function planItem(item, pending) {
    var c = item.change;
    var ui = planUi(c.id);
    var bad = c.check && c.check.ok === false;
    var why = bad ? c.check.reason || 'This change no longer applies.' : '';
    var fail = bad ? '<span class="why" style="color:var(--danger)">' + esc(why) + '</span>' : '';
    var by = c.proposedBy ? '<span class="why" style="color:var(--fg-3)">' +
      esc('Proposed by ' + c.proposedBy) + '</span>' : '';
    return '<div class="need" data-need="' + esc(item.key) + '"><div class="body">' +
      '<div class="l1"><b>Plan change</b><span class="mono">' + esc(c.id) + '</span>' + chip(pending) +
      '</div>' +
      '<span class="why">' + esc(planWords(c)) + '</span>' + planReason(c, ui) + by + planEffects(c) + fail + '</div>' +
      '<div class="acts">' + (hasKey() ? planKeyed(c, ui) : noKey()) + '</div></div>';
  }

  function chip(pending) {
    return pending ? '<span class="chip pending-chip">Agent review pending</span>' : '';
  }

  // ─── Lesson rows ───
  function lessonUi(id) {
    var key = 'lesson:' + id;
    if (!pipe.planUi[key]) pipe.planUi[key] = { confirm: null, busy: null, more: false };
    return pipe.planUi[key];
  }

  function lessonScope(l) {
    var parts = [];
    if (l.role) parts.push('for role ' + l.role);
    if ((l.files || []).length) parts.push('files ' + l.files.join(', '));
    return parts.join('; ');
  }

  function lessonInsight(l, ui) {
    var long = String(l.insight || '').length > REASON_LONG;
    var clamp = ui.more ? '' : ' style="' + CLAMP + '"';
    return '<span class="why"' + clamp + '>' + esc(l.insight) + '</span>' + (long ?
      '<button type="button" class="btn link" data-act="home-lesson-more" data-id="' + esc(l.id) + '">' +
      (ui.more ? 'Show less' : 'Show more') + '</button>' : '');
  }

  var LESSON_ACTS = { ask: 'home-lesson-ask-', confirm: 'home-lesson-confirm', cancel: 'home-lesson-cancel' };

  function lessonItem(item, pending) {
    var l = item.lesson;
    var ui = lessonUi(l.id);
    var scope = lessonScope(l);
    var scopeHtml = scope ? '<span class="why">' + esc(scope) + '</span>' : '';
    var by = l.proposedBy ? '<span class="why" style="color:var(--fg-3)">' +
      esc('Proposed by ' + l.proposedBy) + '</span>' : '';
    return '<div class="need" data-need="' + esc(item.key) + '"><div class="body">' +
      '<div class="l1"><b>Lesson</b><span class="mono">' + esc(l.id) + '</span>' + chip(pending) + '</div>' +
      lessonInsight(l, ui) + scopeHtml + by + '</div>' +
      '<div class="acts">' + (hasKey() ? planKeyed(l, ui, LESSON_ACTS) : noKey()) + '</div></div>';
  }

  function lessonById(id) {
    return (pipe.lessons || []).filter(function (l) { return l.id === id; })[0] || null;
  }

  function askLesson(decision) {
    return function (el) { lessonUi(el.getAttribute('data-id')).confirm = decision; Studio.repaint('home'); };
  }
  function cancelLesson(el) { lessonUi(el.getAttribute('data-id')).confirm = null; Studio.repaint('home'); }
  function moreLesson(el) {
    var ui = lessonUi(el.getAttribute('data-id'));
    ui.more = !ui.more;
    Studio.repaint('home');
  }

  function confirmLesson(el) {
    var id = el.getAttribute('data-id');
    var l = lessonById(id);
    var ui = lessonUi(id);
    if (!l || ui.busy || !ui.confirm) return;
    var decision = ui.confirm;
    ui.busy = decision;
    Studio.repaint('home');
    postJson('/api/pipeline/learnings/decide', { id: id, decision: decision, seen: l.seen }).then(function () {
      pipe.lessons = pipe.lessons.filter(function (x) { return x.id !== id; });
      delete pipe.planUi['lesson:' + id];
      toast(id + DECISION_DONE[decision], 'ok');
    }, function (e) {
      ui.busy = null;
      ui.confirm = null;
      toast(e.message || 'Could not decide ' + id);
    }).then(function () {
      return fetchPipeline(['lessons', 'digest']);
    });
  }

  // ─── Release rows: tasks blocked after three failed checks ───
  function releaseUi(id) {
    var key = 'release:' + id;
    if (!pipe.planUi[key]) pipe.planUi[key] = { confirm: null, busy: null };
    return pipe.planUi[key];
  }

  function releaseActions(t) {
    if (!hasKey()) return noKey();
    var c = { id: t.id };
    var ui = releaseUi(t.id);
    if (ui.busy) return planBtn('home-release-ask', c, 'Releasing...', 'primary', true);
    if (ui.confirm) {
      return '<span class="why">' + esc('Release ' + t.id + '? It gets three new attempts.') + '</span>' +
        planBtn('home-release-confirm', c, 'Release', 'primary') +
        planBtn('home-release-cancel', c, 'Leave it', '');
    }
    return planBtn('home-release-ask', c, 'Release', 'primary') +
      planBtn('home-release-cancel', c, 'Leave it', '');
  }

  function releaseItem(item) {
    var t = item.task;
    return '<div class="need" data-need="' + esc(t.id) + '"><div class="body">' +
      '<div class="l1"><b>Blocked after 3 failed checks</b><span class="mono">' + esc(t.id) + '</span>' +
      '<span>' + esc(t.title) + '</span></div>' +
      '<span class="why">' + esc(needReason(item)) + '</span></div>' +
      '<div class="acts">' + releaseActions(t) + '</div></div>';
  }

  function askRelease(el) {
    releaseUi(el.getAttribute('data-id')).confirm = true;
    Studio.repaint('home');
  }
  function cancelRelease(el) { releaseUi(el.getAttribute('data-id')).confirm = null; Studio.repaint('home'); }

  function confirmRelease(el) {
    var id = el.getAttribute('data-id');
    var ui = releaseUi(id);
    if (ui.busy || !ui.confirm) return;
    ui.busy = true;
    Studio.repaint('home');
    postJson('/api/pipeline/tasks/release', { taskId: id }).then(function () {
      delete pipe.planUi['release:' + id];
      toast(id + ' released', 'ok');
    }, function (e) {
      ui.busy = null;
      ui.confirm = null;
      toast(e.message || 'Could not release ' + id);
    }).then(function () {
      return fetchPipeline(['planChanges', 'tasks', 'status', 'escalations']);
    });
  }

  function decideStyle(follow) {
    return function (el) {
      var rule = el.getAttribute('data-id');
      postJson('/api/pipeline/style/decide', { rule: rule, follow: follow }).then(function () {
        toast(rule + ': follow ' + follow, 'ok');
      }, function (e) {
        toast(e.message || 'Could not decide ' + rule);
      }).then(function () { return fetchPipeline(['status']); });
    };
  }

  function planChangeById(id) {
    return pipe.planChanges.filter(function (c) { return c.id === id; })[0] || null;
  }

  function askPlan(decision) {
    return function (el) { planUi(el.getAttribute('data-id')).confirm = decision; Studio.repaint('home'); };
  }
  function cancelPlan(el) { planUi(el.getAttribute('data-id')).confirm = null; Studio.repaint('home'); }
  function morePlan(el) {
    var ui = planUi(el.getAttribute('data-id'));
    ui.more = !ui.more;
    Studio.repaint('home');
  }

  function confirmPlan(el) {
    var id = el.getAttribute('data-id');
    var c = planChangeById(id);
    var ui = planUi(id);
    if (ui.busy || !ui.confirm) return;
    if (!c || !c.seen) {
      ui.confirm = null;
      Studio.repaint('home');
      toast(id + ' is no longer waiting here. Refresh and try again.');
      return;
    }
    var decision = ui.confirm;
    ui.busy = decision;
    Studio.repaint('home');
    postJson('/api/pipeline/plan-changes/decide', { id: id, decision: decision, seen: c.seen }).then(function () {
      pipe.planChanges = pipe.planChanges.filter(function (x) { return x.id !== id; });
      delete pipe.planUi[id];
      toast(id + DECISION_DONE[decision], 'ok');
    }, function (e) {
      ui.busy = null;
      ui.confirm = null;
      toast(id + ' was not saved: ' + (e.message || 'the request failed'));
    }).then(function () {
      return fetchPipeline(['planChanges', 'tasks', 'status', 'escalations']);
    });
  }

  // Exported on Studio so later pages render the same rows.
  function needItem(item) {
    if (item.kind === 'style') return styleItem(item);
    if (item.kind === 'plan') return planItem(item);
    if (item.kind === 'lesson') return lessonItem(item);
    if (item.kind === 'release' && item.task.attempt >= item.task.maxAttempts) return releaseItem(item);
    var t = item.task;
    return '<div class="need" data-need="' + esc(t.id) + '"><div class="body">' +
      '<div class="l1"><b>Human Decision Required</b><span class="mono">' + esc(t.id) + '</span></div>' +
      '<span class="why">' + esc(needReason(item)) + '</span></div>' +
      '<div class="acts">' + needActions(item) + '</div></div>';
  }

  function decisionQueue(model) {
    var n = model.needsYou;
    if (!n.length) return waitingReview();
    var count = n.length + (n.length === 1 ? ' item' : ' items');
    return '<section class="home-sec decisions" data-sec="decisions"><div class="sec-head"><h2>Decisions</h2>' +
      rightText(count) + '</div>' + n.map(needItem).join('') + '</section>' + waitingReview();
  }

  // Proposals no agent has reviewed yet; the owner may decide them first.
  function waitingItems() {
    var out = [];
    planList().forEach(function (c) {
      if (c.status === 'proposed' && !(c.review && c.review.held)) {
        out.push(planItem({ key: 'plan:' + c.id, change: c }, true));
      }
    });
    lessonList().forEach(function (l) {
      if (l.status === 'proposed' && !(l.review && l.review.held)) {
        out.push(lessonItem({ key: 'lesson:' + l.id, lesson: l }, true));
      }
    });
    return out;
  }

  function waitingReview() {
    var rows = waitingItems();
    if (!rows.length) return '';
    return '<details class="waiting" data-sec="waiting"><summary>Waiting for agent review (' + rows.length +
      ')</summary>' + rows.join('') + '</details>';
  }

  function readyTasks(model) {
    return model.tasks.filter(Studio.status.isReady);
  }

  function dispatchBtn(id, label, cls) {
    return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-act="home-dispatch" data-id="' +
      esc(id) + '">' + esc(label) + '</button>';
  }

  function taskCells(t) {
    return '<span class="mono id">' + esc(t.id) + '</span>' +
      '<button type="button" class="t link" data-task="' + esc(t.id) + '">' + esc(t.title) + '</button>' +
      '<span class="agent">' + esc(Studio.agentInfo(t.agent).label) + '</span>';
  }

  function runRow(t) {
    var since = t.startT ? ' data-since="' + t.startT + '">' + Studio.fmt.dur(Studio.now() - t.startT) : '>';
    var row = '<div class="row run-row">' + taskCells(t) +
      '<span class="state">Running</span>' +
      '<span class="mono num timer"' + since + '</span></div>';
    var log = '<span class="mono log">' + esc(t.latestLog || '') + '</span>';
    var watch = t.run ? '<button type="button" class="btn" data-act="home-console" data-id="' +
      esc(t.id) + '">Watch live</button>' : '';
    return row + '<div class="row sub-row">' + log + watch + '</div>';
  }

  // The page also renders without the shell queue helpers, as in the pure tests.
  function queueNow() { return typeof pipe !== 'undefined' ? pipe.queue : null; }

  function queueDetail(q) {
    if (q.state === 'done' && q.milestoneId && q.branch) {
      var cmd = 'git merge ' + q.branch;
      return '<span>' + esc(q.milestoneId) + ' is ready on <span class="mono">' + esc(q.branch) +
        '</span></span><span class="copy-wrap"><span class="tooltip">Copied!</span>' +
        '<button type="button" class="btn" data-act="home-copy-merge" data-cmd="' + esc(cmd) +
        '">Copy</button></span>';
    }
    var out = q.milestoneId ? '<span>' + esc(q.milestoneId) + '</span>' : '';
    if (q.branch) out += '<span class="mono">' + esc(q.branch) + '</span>';
    var paused = q.state === 'paused_limit' || q.state === 'paused_owner';
    if (paused && q.resumeAt) out += '<span>resumes at ' + esc(Studio.queueClock(q.resumeAt)) + '</span>';
    return out;
  }

  function queueLine() {
    var q = queueNow();
    if (!q || !Studio.queueChip) return '';
    return section('queue', 'Queue', '', '<div class="row calm">' + Studio.queueChip(q) +
      queueDetail(q) + '</div>');
  }

  function nowRunning(model) {
    var r = model.running;
    if (r.length) return section('running', 'Now running', rightText(r.length + ' running'), r.map(runRow).join(''));
    var next = readyTasks(model)[0];
    var btn = next ? dispatchBtn(next.id, 'Dispatch ' + next.id, 'primary') : '';
    return section('running', 'Now running', '', '<div class="row calm"><span>No agent is running.</span>' + btn + '</div>');
  }

  function nextRow(t) {
    var end = Studio.status.isReady(t) ? dispatchBtn(t.id, 'Dispatch') :
      '<span class="wait">' + esc(Studio.status.waitText(t)) + '</span>';
    return '<div class="row next-row">' + taskCells(t) + end + '</div>';
  }

  function upNext(model) {
    var list = model.tasks.filter(function (t) { return t.status === 'pending'; });
    var ready = list.filter(Studio.status.isReady);
    var waiting = list.filter(function (t) { return !Studio.status.isReady(t); });
    var rows = ready.concat(waiting).slice(0, UP_NEXT_CAP);
    var body = rows.length ? rows.map(nextRow).join('') :
      '<div class="row calm">Nothing is waiting.</div>';
    return section('next', 'Up next', '', body);
  }

  function milestoneProgress(model) {
    var m = model.milestones.filter(function (x) { return x.id === model.activeMilestoneId; })[0];
    if (!m) return '';
    var pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
    var body = '<div class="row ms-row" data-ms="' + esc(m.id) + '"><span class="mono id">' + esc(m.id) + '</span>' +
      '<span class="t">' + esc(m.name) + '</span><span class="mono num">' + m.done + ' of ' + m.total + '</span></div>' +
      '<div class="progress"><i style="width:' + pct + '%"></i></div>';
    return section('milestone', 'Milestone', '', body);
  }

  // One event per task that has started or finished; the state word comes from its status now.
  function activityEvents(model) {
    var out = [];
    model.tasks.forEach(function (t) {
      var at = t.status === 'completed' ? (t.endT || t.startT) : t.startT;
      if (at) out.push({ at: at, task: t });
    });
    return out.sort(function (a, b) { return b.at - a.at; }).slice(0, ACTIVITY_CAP);
  }

  function activityState(t) {
    var word = Studio.status.word(Studio.status.bucket(t));
    var took = t.status === 'completed' && t.durationMs ? ', took ' + Studio.fmt.dur(t.durationMs) : '';
    return word + took;
  }

  function activityRow(e) {
    var t = e.task;
    return '<div class="row act-row" data-event="' + esc(t.id) + '"><span class="mono num when">' +
      Studio.ui.when(e.at) + '</span><button type="button" class="t link" data-task="' + esc(t.id) + '">' +
      esc(t.title) + '</button><span class="state">' + esc(activityState(t)) + '</span></div>';
  }

  function recentActivity(model) {
    var list = activityEvents(model);
    var body = list.length ? list.map(activityRow).join('') : '<div class="row calm">Nothing has happened yet.</div>';
    return section('activity', 'Recent activity', '', body);
  }

  function skeleton() {
    var row = '<div class="row skel-row"><div class="skel"></div></div>';
    return '<div class="home">' + head() + '<section class="home-sec" aria-busy="true">' +
      row + row + row + row + '</section></div>';
  }

  function render(ctx) {
    var model = ctx.model;
    if (!model.milestones.length) {
      return '<div class="home">' + head() +
        '<div class="row calm">No plan yet. Ask the architect to design one.</div></div>';
    }
    return '<div class="home">' + head() + decisionQueue(model) + queueLine() + nowRunning(model) + upNext(model) +
      milestoneProgress(model) + recentActivity(model) + '</div>';
  }

  function copyStyle(el) { copyText(el.getAttribute('data-cmd'), el); }

  function forward(name) {
    return function (el) { Studio.taskAction(name, el.getAttribute('data-id')); };
  }

  Studio.needItem = needItem;

  Studio.registerPage('home', {
    deps: ['status', 'tasks', 'telemetry', 'runs', 'escalations', 'planChanges', 'session', 'lessons', 'queue'],
    render: render,
    skeleton: skeleton,
    actions: {
      'home-start': forward('start'), 'home-proposal': forward('proposal'), 'home-ask': forward('ask'),
      'home-console': forward('logs'), 'home-copy-style': copyStyle, 'home-copy-merge': copyStyle, 'home-dispatch': forward('dispatch'),
      'home-plan-ask-approve': askPlan('approve'), 'home-plan-ask-reject': askPlan('reject'),
      'home-plan-cancel': cancelPlan, 'home-plan-confirm': confirmPlan, 'home-plan-more': morePlan,
      'home-lesson-ask-approve': askLesson('approve'), 'home-lesson-ask-reject': askLesson('reject'),
      'home-lesson-cancel': cancelLesson, 'home-lesson-confirm': confirmLesson, 'home-lesson-more': moreLesson,
      'home-release-ask': askRelease, 'home-release-cancel': cancelRelease,
      'home-release-confirm': confirmRelease,
      'home-style-nativ': decideStyle('nativ'), 'home-style-codebase': decideStyle('codebase')
    }
  });
`;
