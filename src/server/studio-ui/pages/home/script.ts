// Home page client script: one pure render from the shared model. Decisions live in the right panel.
export const homeScript = String.raw`  var esc = Studio.ui.esc;

  // The page also renders without the pipeline state, as in the pure tests.
  function hasKey() { return typeof pipe !== 'undefined' && !!pipe.session && pipe.session.human === true; }

  function skeleton() {
    var row = '<div class="row skel-row"><div class="skel"></div></div>';
    return '<div class="home">' + bentoHead() + '<section class="home-sec" aria-busy="true">' +
      row + row + row + row + '</section></div>';
  }

  function render(ctx) {
    var model = ctx.model;
    if (!model.milestones.length) {
      return '<div class="home">' + bentoHead() +
        '<div class="row calm">No plan yet. Ask the architect to design one.</div></div>';
    }
    return '<div class="home">' + bentoHead(model) + bentoGrid(model) + '</div>';
  }

  function copyStyle(el) { copyText(el.getAttribute('data-cmd'), el); }

  function forward(name) {
    return function (el) { Studio.taskAction(name, el.getAttribute('data-id')); };
  }

  Studio.registerPage('home', {
    deps: ['status', 'tasks', 'telemetry', 'runs', 'escalations', 'planChanges', 'session', 'lessons', 'queue',
      'activity'],
    render: render,
    skeleton: skeleton,
    onShow: function () { loadBento(); },
    actions: {
      'retry': retryTile, 'home-agents': function () { Studio.go('agents'); },
'home-pause': queueCall('home-pause'),
      'home-run': queueCall('home-run'), 'home-stop-menu': toggleStopMenu,
      'home-stop-after': queueCall('home-stop-after'), 'home-stop-now': stopNow,
      'home-start': forward('start'), 'home-proposal': forward('proposal'), 'home-ask': forward('ask'),
      'home-console': forward('logs'), 'home-copy-style': copyStyle, 'home-copy-merge': copyStyle,
      'home-dispatch': forward('dispatch')
    }
  });
`;
