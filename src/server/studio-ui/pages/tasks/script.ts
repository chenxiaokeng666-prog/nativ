import { tasksWorktreesScript } from './worktrees-tab.js';

// Tasks page: header, stats and three tabs (Board, Flow, Worktrees) on one screen.
const tasksMainScript = String.raw`  var ui = Studio.ui;
  var esc = ui.esc;
  var KEY = 'nativ-studio:tasks-tab';
  var TABS = [['board', 'Board'], ['flow', 'Flow'], ['worktrees', 'Worktrees']];
  var view = { tab: null };
  var LANES = [['waiting', 'Waiting'], ['working', 'Working'], ['checking', 'Checking'], ['done', 'Done']];
  var DOT = { waiting: '--fg-3', working: '--run', checking: '--warn', done: '--ok' };

  function readTab() {
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { saved = null; }
    return saved === 'flow' || saved === 'worktrees' ? saved : 'board';
  }

  function liveAgents() {
    if (typeof pipe === 'undefined' || !pipe.agents) return [];
    return pipe.agents.agents || [];
  }

  // The model recorded for this task, else the model of the same role's card.
  function modelOf(t) {
    var list = liveAgents();
    var own = list.filter(function (a) { return a.taskId === t.id && a.model; })[0];
    if (own) return Studio.names.model(own.model);
    if (t.run && t.run.model) return Studio.names.model(t.run.model);
    var same = list.filter(function (a) { return a.role === t.agent && a.model; })[0];
    return same ? Studio.names.model(same.model) : '';
  }

  function stepOf(t) {
    var own = liveAgents().filter(function (a) { return a.taskId === t.id && a.step; })[0];
    return own ? own.step : null;
  }

  function shortId(id) { return String(id).replace(/^task-/, ''); }

  function saveTab(tab) {
    try { localStorage.setItem(KEY, tab); } catch (e) { /* private mode: not remembered */ }
  }

  function laneOf(t) {
    if (t.status === 'completed' || t.status === 'dropped') return 'done';
    if (t.status === 'in_progress') return t.run && t.run.status === 'verifying' ? 'checking' : 'working';
    return 'waiting';
  }

  // Returns [text, color token].
  function noteOf(t) {
    if (t.status === 'completed') return [t.attempt > 1 ? 'try ' + t.attempt : 'first try', '--ok'];
    if (t.status === 'in_progress') {
      var step = stepOf(t);
      if (laneOf(t) === 'working' && step) return ['step ' + step, '--run'];
      if (laneOf(t) === 'working') return ['try ' + (t.attempt || 1) + ' of ' + t.maxAttempts, '--run'];
      return ['try ' + (t.attempt || 1) + ' of ' + t.maxAttempts, '--warn'];
    }
    if (t.status === 'blocked') return ['blocked', '--bad'];
    if (t.waitingOn.length && !t.stale) return ['after ' + t.waitingOn.map(shortId).join(', '), '--fg-3'];
    return ['ready', '--ok'];
  }

  function whoLine(t) {
    var model = modelOf(t);
    var role = t.agent || 'unassigned';
    return model ? role + ' · ' + model : role;
  }

  function card(t) {
    var note = noteOf(t);
    return '<button type="button" class="tcard" data-act="tasks-open" data-tid="' + esc(t.id) + '">' +
      '<span class="tid">' + esc(t.id) + '</span><span class="ttitle">' + esc(t.title) + '</span>' +
      '<span class="tmeta"><span class="twho">' + esc(whoLine(t)) + '</span>' +
      '<span class="tnote" style="color:var(' + note[1] + ')">' + esc(note[0]) + '</span></span></button>';
  }

  function lane(key, label, tasks) {
    var body = tasks.length ? tasks.map(card).join('') : '<p class="col-empty">None</p>';
    return '<section class="col" data-col="' + key + '"><h2 class="col-head"><span class="dot" style="background:var(' +
      DOT[key] + ')"></span>' + label + '<span class="count">' + tasks.length + '</span></h2>' + body + '</section>';
  }

  function laneTasks(m, key) {
    var list = m.tasks.filter(function (t) { return t.status !== 'dropped' && laneOf(t) === key; });
    return key === 'done' ? list.reverse() : list;
  }

  function droppedFold(m) {
    var gone = m.tasks.filter(function (t) { return t.status === 'dropped'; });
    if (!gone.length) return '';
    var rows = gone.map(function (t) { return ui.taskRow(t, t.drop && t.drop.replacedBy ? 'replaced' : ''); });
    return ui.fold({ title: 'Dropped tasks ' + gone.length, body: rows.join('') });
  }

  function board(m) {
    var cols = LANES.map(function (l) { return lane(l[0], l[1], laneTasks(m, l[0])); }).join('');
    return '<div class="scroll-x"><div class="board">' + cols + '</div></div>' + droppedFold(m);
  }

  function stats(m) {
    var live = m.tasks.filter(function (t) { return t.status !== 'dropped'; });
    var count = function (fn) { return live.filter(fn).length; };
    var item = function (label, value) { return Studio.tiles.stat({ label: label, value: value }); };
    return '<div class="tstats">' +
      item('tasks in ' + m.id, live.length) +
      item('done and verified', count(function (t) { return t.status === 'completed'; })) +
      item('being worked on', count(function (t) { return t.status === 'in_progress'; })) +
      item('blocked', count(function (t) { return t.status === 'blocked'; })) + '</div>';
  }

  function tabs() {
    var btns = TABS.map(function (t) {
      return '<button type="button" class="seg" data-act="tasks-tab" data-tab="' + t[0] +
        '" aria-pressed="' + (view.tab === t[0]) + '">' + t[1] + '</button>';
    }).join('');
    return '<div class="tseg" role="group" aria-label="Tasks view">' + btns + '</div>';
  }

  // Starts at the active milestone; the shell handler reads data-ms-select.
  function milestonePick() {
    var model = Studio.model;
    var current = Studio.state.milestoneId || (Studio.activeMilestone() || {}).id;
    var opts = model.milestones.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === current ? ' selected' : '') + '>' +
        esc(x.id + ' · ' + x.short) + '</option>';
    }).join('');
    return '<select class="sel" id="tasks-ms" data-ms-select data-fact="milestone" aria-label="Milestone">' +
      opts + '</select>';
  }

  function head(m) {
    var pick = milestonePick();
    var add = ui.button({ text: '+ Add task', data: { name: 'act', value: 'tasks-add' } });
    return '<header class="thead"><h1>Tasks</h1><label for="tasks-ms">Milestone</label>' + pick + add +
      '</header>';
  }

  function openFromCard(t) {
    var run = t.run;
    var recorded = run && run.runId && laneOf(t) !== 'waiting' && t.status !== 'dropped';
    if (recorded && typeof Studio.openTranscript === 'function') return Studio.openTranscript(run.runId, t.id);
    return Studio.openTask(t.id);
  }

  Studio.openTasksTab = function (name) {
    view.tab = TABS.some(function (t) { return t[0] === name; }) ? name : 'board';
    saveTab(view.tab);
    Studio.go('tasks');
  };

  function flowTab(ctx) {
    var flow = Studio.pages.flow;
    if (!flow) return ui.empty('Flow is not available', '');
    return '<div class="scroll-x">' + flow.render(ctx, true) + '</div>';
  }

  // Reuse the Flow page handlers; they repaint the current view.
  function flowAct(name) {
    return function (el, ctx) {
      var flow = Studio.pages.flow;
      if (flow) flow.actions[name](el, ctx);
    };
  }

  function body(m, ctx) {
    if (view.tab === 'flow') return flowTab(ctx);
    if (view.tab === 'worktrees') return renderWorktreesTab(ctx);
    return board(m);
  }

  function skeleton() {
    return '<div class="panel-head"><div class="panel-title"><h1>Tasks</h1></div></div>' +
      '<div class="skeleton"></div>';
  }

  Studio.registerPage('tasks', {
    deps: ['tasks', 'runs', 'escalations', 'agents'],
    skeleton: skeleton,
    onShow: function () {
      if (typeof fetchPipeline === 'function') fetchPipeline(['agents']);
      loadWorktreesTab();
    },
    render: function (ctx) {
      var model = ctx.model;
      if (!view.tab) view.tab = readTab();
      if (!model.milestones.length) {
        return head(null) + '<div class="tempty"><p>No plan yet. Ask the architect to design one.</p></div>';
      }
      var wanted = ctx.state.milestoneId || model.activeMilestoneId;
      var m = model.milestones.filter(function (x) { return x.id === wanted; })[0];
      if (!m) return head(null) + ui.empty('No milestones yet', 'Add tasks to the plan to see them here.');
      return '<div class="tasks">' + head(m) + stats(m) + tabs() + body(m, ctx) + '</div>';
    },
    actions: {
      'tasks-tab': function (el) {
        view.tab = el.getAttribute('data-tab');
        saveTab(view.tab);
        Studio.repaint('tasks');
      },
      'tasks-open': function (el) {
        var t = Studio.model && Studio.model.byId[el.getAttribute('data-tid')];
        if (t) openFromCard(t);
        else Studio.openTask(el.getAttribute('data-tid'));
      },
      'tasks-add': function () { toast('Ask the architect to add a task to the plan.', 'ok'); },
      'tasks-wt-open': function (el) { Studio.openTask(el.getAttribute('data-tid')); },
      'tasks-wt-log': function (el) { Studio.taskAction('logs', el.getAttribute('data-tid')); },
      'flow-mode': flowAct('flow-mode'),
      'flow-focus': flowAct('flow-focus'),
      'flow-clear': flowAct('flow-clear'),
      'flow-implied': flowAct('flow-implied'),
      'tasks-wt-retry': function () { return loadWorktreesTab(); }
    }
  });
`;

export const tasksScript = [tasksWorktreesScript, tasksMainScript].join('');
