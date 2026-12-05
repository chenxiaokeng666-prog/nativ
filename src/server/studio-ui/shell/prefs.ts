// Studio.prefs: choices kept in this browser only. rightPanel false hides the right panel.
export const prefsScript = String.raw`  // ─── Browser preferences ───────────────────────────────────────────────────
  var PREFS_KEY = 'nativ-studio:prefs';

  function readPrefs() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(PREFS_KEY)); } catch (e) { /* none or private mode */ }
    return { rightPanel: !(saved && saved.rightPanel === false) };
  }

  Studio.prefs = readPrefs();

  function paintPrefs() {
    var root = document.documentElement;
    if (Studio.prefs.rightPanel) root.removeAttribute('data-right-panel');
    else root.setAttribute('data-right-panel', 'off');
  }

  Studio.setRightPanel = function (on) {
    Studio.prefs.rightPanel = !!on;
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(Studio.prefs)); } catch (e) { /* private mode */ }
    paintPrefs();
    if (Studio.state && Studio.state.view) Studio.repaint(Studio.state.view);
  };

  paintPrefs();

  // Home's "Needs you · N" is the way back to the hidden panel.
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.home-needs')) Studio.setRightPanel(true);
  });
  Studio.onPaint(function () {
    document.querySelectorAll('.home-needs:not([role])').forEach(function (el) {
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
    });
  });
`;
