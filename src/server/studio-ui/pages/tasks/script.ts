import { tasksWorktreesScript } from './worktrees-tab.js';

// Tasks page: header, stats and three tabs (Board, Flow, Worktrees) on one screen.
const tasksMainScript = String.raw`  var ui = Studio.ui;
  var esc = ui.esc;
  var KEY = 'nativ-studio:tasks-tab';
  var TABS = [['board', 'Board'], ['flow', 'Flow'], ['worktrees', 'Worktrees']];
  var view = { tab: null };
  var LANES = [['waiting', 'Waiting'], ['working', 'Working'], ['checking', 'Checking'], ['done', 'Done']];

  function readTab() {
    var saved = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { saved = null; }
    return saved === 'flow' || saved === 'worktrees' ? saved : 'board';
  }

  function saveTab(tab) {
    try { localStorage.setItem(KEY, tab); } catch (e) { /* private mode: not remembered */ }
  }

  function laneOf(t) {
    if (t.status === 'completed' || t.status === 'dropped') return 'done';
    if (t.status === 'in_progress') return t.run && t.run.status === 'verifying' ? 'checking' : 'working';
    return 'waiting';
  }

  function noteOf(t) {
    if (t.status === 'completed') return t.attempt > 1 ? 'try ' + t.attempt : 'first try';
    if (t.status === 'in_progress') return 'try ' + (t.attempt || 1) + ' of ' + t.maxAttempts;
    if (t.status === 'blocked') return 'paused';
    if (t.waitingOn.length && !t.stale) return 'after ' + t.waitingOn.join(', ');
    return 'ready';
  }

  function agentLine(t) {
    var run = t.run || {};
    var who = ui.esc(Studio.agentInfo(t.agent).label);
    return run.model ? who + ' · ' + esc(run.model) : who;
  }

  function card(t) {
    return '<button type="button" class="tcard ' + esc(t.status) + '" data-act="tasks-open" data-tid="' +
      esc(t.id) + '"><div class="l1"><span class="mono faint">' + esc(t.id) + '</span></div>' +
      '<div class="title">' + esc(t.title) + '</div><div class="meta">' + agentLine(t) + '</div>' +
      '<div class="note">' + esc(noteOf(t)) + '</div></button>';
  }

  function lane(key, label, tasks) {
    var body = tasks.length ? tasks.map(card).join('') : '<p class="col-empty">None</p>';
    return '<div class="col" data-col="' + key + '"><div class="col-head">' + label +
      '<span class="count">' + tasks.length + '</span></div>' + body + '</div>';
  }

  function board(m) {
    var cols = LANES.map(function (l) {
      var tasks = m.tasks.filter(function (t) { return laneOf(t) === l[0]; });
      return lane(l[0], l[1], tasks);
    }).join('');
    return '<div class="scroll-x"><div class="board">' + cols + '</div></div>';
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

  function head(m) {
    var lead = m ? esc(m.name) : 'The work of one milestone, by state.';
    return '<div class="panel-head"><div class="panel-title"><h1>Tasks</h1><p class="lead">' + lead +
      '</p></div><div class="panel-actions">' + ui.milestoneSelect() +
      '<button type="button" class="btn" data-act="tasks-add">+ Add task</button></div></div>';
  }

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
    deps: ['tasks', 'runs', 'escalations'],
    skeleton: skeleton,
    onShow: function () { loadWorktreesTab(); },
    render: function (ctx) {
      var model = ctx.model;
      if (!view.tab) view.tab = readTab();
      if (!model.milestones.length) {
        return head(null) + '<div class="tempty"><p>No plan yet. Ask the architect to design one.</p></div>';
      }
      var wanted = ctx.state.milestoneId || model.activeMilestoneId;
      var m = model.milestones.filter(function (x) { return x.id === wanted; })[0];
      if (!m) return head(null) + ui.empty('No milestones yet', 'Add tasks to the plan to see them here.');
      return head(m) + stats(m) + tabs() + body(m, ctx);
    },
    actions: {
      'tasks-tab': function (el) {
        view.tab = el.getAttribute('data-tab');
        saveTab(view.tab);
        Studio.repaint('tasks');
      },
      'tasks-open': function (el) { Studio.openTask(el.getAttribute('data-tid')); },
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
