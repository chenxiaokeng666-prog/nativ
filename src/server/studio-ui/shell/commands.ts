// The first palette commands: theme and dispatching the next ready task.
export const commandsScript = String.raw`  // ─── Palette commands ──────────────────────────────────────────────────────
  Studio.hasKey = function () { return !!pipe.session.human; };

  function nextReadyTask() {
    var model = Studio.model;
    if (!model) return null;
    var ready = model.tasks.filter(function (t) { return t.status === 'pending' && t.isAvailable; });
    return ready.length ? ready[0] : null;
  }

  ['Light', 'Dark', 'System'].forEach(function (name) {
    var mode = name.toLowerCase();
    Studio.commands.add({
      id: 'theme-' + mode, label: 'Theme: ' + name, words: 'theme appearance colour mode ' + mode,
      enabled: function () { return true; },
      run: function () { Studio.setTheme(mode); },
    });
  });

  [['claude', 'Claude'], ['openai', 'OpenAI'], ['gemini', 'Gemini'], ['antigravity', 'Antigravity']]
    .forEach(function (row) {
      Studio.commands.add({
        id: 'connect-' + row[0], label: 'Connect or disconnect ' + row[1],
        words: 'connect disconnect sign in key provider access models ' + row[0],
        needsKey: true,
        enabled: function () { return true; },
        run: function () { Studio.openProviderForm(row[0]); },
      });
    });

  Studio.commands.add({
    id: 'all-runs', label: 'All runs',
    words: 'runs transcripts activity list watch agents history',
    enabled: function () { return typeof Studio.openRunList === 'function'; },
    run: function () { Studio.openRunList(); },
  });

  Studio.commands.add({
    id: 'dispatch-next',
    get label() { var t = nextReadyTask(); return 'Dispatch ' + (t ? t.id : 'next task'); },
    words: 'dispatch run start next task',
    needsKey: true,
    enabled: function () { return !!nextReadyTask(); },
    run: function () { var t = nextReadyTask(); if (t) openDispatchDialog(t.id); },
  });

`;
