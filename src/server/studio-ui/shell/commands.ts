import { PALETTE_COMMANDS } from '../../../modules/state/index.js';

// Policy rows as a single-quoted script literal (rows hold no quotes).
export function namedCommands(table: [string, string][] = PALETTE_COMMANDS): string {
  for (const row of table) {
    if (row.some((field) => /['\\\n\r]/.test(field))) {
      throw new Error(`Palette command row has a quote, backslash or newline: ${JSON.stringify(row)}`);
    }
  }
  const rows = table.map(([cmd, words]) => `['${cmd}', '${words}']`);
  return `[${rows.join(', ')}]`;
}

// The first palette commands: theme and dispatching the next ready task.
export const commandsScript = String.raw`  // ─── Palette commands ────────────────────────────────────────────────────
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

  // A named command lives in the terminal: Enter copies it, Studio never runs it.
  function copyCommand(text) {
    var done = function () { toast('Copied. Run it in your terminal.', 'ok'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }

  ${namedCommands()}
    .forEach(function (row) {
      Studio.commands.add({
        id: 'cli-' + row[0].replace(/ /g, '-'), label: row[0], right: row[0], named: true,
        words: row[1],
        enabled: function () { return true; },
        run: function () { copyCommand(row[0]); },
      });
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
