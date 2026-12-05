import { flowLayoutScript } from './layout.js';
import { flowPlanScript } from './plan-view.js';

// Flow page: registration, header and click handling. The graph lives in plan-view.
const flowMainScript = String.raw`  var ui = Studio.ui;

  function flowHead(m, embedded) {
    if (embedded) return '';
    return '<div class="panel-head"><div class="panel-title"><h1>Flow</h1><p class="lead">' +
      (m ? ui.esc(m.name) : 'How the work in one milestone connects.') + '</p></div>' +
      '<div class="panel-actions">' + ui.milestoneSelect() + '</div></div>';
  }

  function flowShowFocus() {
    var id = Studio.state.focusTaskId;
    if (!id || typeof document === 'undefined') return;
    setTimeout(function () {
      var el = document.querySelector('.flow-view [data-id="' + String(id).replace(/["\\]/g, '') + '"]');
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'center' });
    }, 0);
  }

  function wrap(html) { return '<div class="flow-view">' + html + '</div>'; }

  function flowDrawn(m) {
    return m.tasks.filter(function (t) { return t.status !== 'dropped'; }).length;
  }

  Studio.registerPage('flow', {
    deps: ['tasks', 'runs'],
    onShow: flowShowFocus,
    render: function (ctx, embedded) {
      var wanted = ctx.state.milestoneId || ctx.model.activeMilestoneId;
      var m = ctx.model.milestones.filter(function (x) { return x.id === wanted; })[0];
      if (!m) return wrap(flowHead(null, embedded) + ui.empty('No milestones yet', 'Add tasks to the plan to see them here.'));
      var body = !flowDrawn(m) ? ui.empty('This milestone has no tasks yet.', '')
        : flowPlan(m, ctx.state.focusTaskId);
      return wrap(flowHead(m, embedded) + body);
    },
    actions: {
      'flow-focus': function (el) {
        var id = el.getAttribute('data-id');
        if (Studio.state.focusTaskId === id) { Studio.closeDetail(); return; }
        Studio.state.focusTaskId = id;
        Studio.openTask(id);
        Studio.repaint();
      },
      'flow-clear': function () { Studio.closeDetail(); }
    }
  });
`;

export const flowScript = [flowLayoutScript, flowPlanScript, flowMainScript].join('');
