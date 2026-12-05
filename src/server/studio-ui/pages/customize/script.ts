// Customize page: tile toggles, live preview, density, panel and theme; every change saves at once.
export const customizeScript = String.raw`
  var CZ_URL = '/api/pipeline/studio/home';
  var CZ_KEY_NOTE = 'Open Studio from your own terminal to change these.';
  var CZ_TILES = [['agents', 'Live agents', 2], ['usage', 'Usage window', 1],
    ['first', 'Passed first try', 1], ['milestone', 'Milestone progress', 1],
    ['spend', 'Spend this week', 1], ['mix', 'Model mix', 2], ['feed', 'Just happened', 2],
    ['worktrees', 'Worktrees', 1]];
  var CZ_DENSITY = [{ id: 'comfortable', label: 'Comfortable' }, { id: 'compact', label: 'Compact' }];
  var CZ_THEME = [{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }, { id: 'system', label: 'System' }];
  var cz = { tiles: [], density: 'comfortable', error: '', loaded: false };

  function czHasKey() { return !!(pipe.session && pipe.session.human); }

  function czToggleBtn(t) {
    var on = cz.tiles.indexOf(t[0]) >= 0;
    return '<button type="button" class="cz-toggle" data-act="cz-toggle" data-key="' + t[0] +
      '" aria-pressed="' + on + '"' + (czHasKey() ? '' : ' disabled') + '><span class="cz-check"></span>' +
      esc(t[1]) + '</button>';
  }

  function czPreviewTile(t) {
    return '<div class="cz-tile span' + t[2] + '">' + esc(t[1]) + '</div>';
  }

  function czShown() { return CZ_TILES.filter(function (t) { return cz.tiles.indexOf(t[0]) >= 0; }); }

  function czDensity() {
    var html = Studio.ui.segmented(CZ_DENSITY, cz.density, 'Density')
      .replace(/data-seg=/g, 'data-act="cz-density"' + (czHasKey() ? '' : ' disabled') + ' data-seg=');
    return html.replace('role="group"', 'role="radiogroup"');
  }

  function czPanelBox() {
    return '<label class="cz-panel"><input type="checkbox" data-act="cz-panel"' +
      (Studio.prefs.rightPanel ? ' checked' : '') + '>Show the right panel</label>';
  }

  function czTheme() {
    var pills = Studio.ui.pills(CZ_THEME, Studio.theme())
      .replace(/data-pill=/g, 'data-act="cz-theme" data-pill=');
    return '<section class="cz-row"><span class="cz-label">Theme</span>' + pills + '</section>';
  }

  function czWorkspace() {
    var main = mainWorktree();
    var brand = document.getElementById('brand');
    var name = (pipe.status && pipe.status.projectName) || (brand && brand.getAttribute('data-project')) || '';
    var version = brand ? brand.getAttribute('data-version') : '';
    var rows = [['Project', name], ['Branch', main ? main.branch : ''], ['Folder', main ? main.path : ''],
      ['Version', version ? 'v' + version : '']];
    var body = rows.filter(function (r) { return r[1]; }).map(function (r) {
      return '<div class="cz-fact"><span>' + esc(r[0]) + '</span><code>' + esc(r[1]) + '</code></div>';
    }).join('');
    return Studio.ui.fold({ title: 'About this workspace', body: body });
  }

  function czCanvas() {
    var note = czHasKey() ? '' : '<p class="cz-note">' + CZ_KEY_NOTE + '</p>';
    var shown = czShown();
    return '<section class="cz-tiles">' + CZ_TILES.map(czToggleBtn).join('') + '</section>' + note +
      '<section class="cz-preview cz-' + cz.density + '" aria-label="Preview">' +
      '<div class="cz-count">Home preview · ' + shown.length + ' tiles</div>' +
      '<div class="cz-grid">' + shown.map(czPreviewTile).join('') + '</div></section>' +
      '<section class="cz-row"><span class="cz-label">Density</span>' + czDensity() + czPanelBox() + '</section>';
  }

  function czState() {
    if (cz.error) return '<p class="cz-error" role="alert">' + esc(cz.error) + '</p>';
    if (!cz.loaded) return '<p class="cz-note" role="status">Loading your layout...</p>';
    return '';
  }

  function renderCustomize() {
    var head = '<header><h1>Customize home</h1><div class="cz-sub">Choose the tiles on your home ' +
      'screen. The preview updates as you go.</div></header>';
    var canvas = cz.loaded ? czCanvas() : '';
    return '<div class="cz">' + head + czState() + canvas + czTheme() + czWorkspace() + '</div>';
  }

  function czLoad() {
    return api(CZ_URL).then(function (b) {
      cz.tiles = b.tiles.slice();
      cz.density = b.density || 'comfortable';
      cz.error = '';
      cz.loaded = true;
    }, function (e) {
      cz.error = e.message || 'Could not load the layout';
    }).then(function () { Studio.repaint('customize'); });
  }

  // Shows the choice at once, saves it, and puts the old one back with a toast if the save fails.
  function czSave(next) {
    var before = { tiles: cz.tiles, density: cz.density };
    cz.tiles = next.tiles;
    cz.density = next.density;
    Studio.repaint('customize');
    var body = JSON.stringify({ tiles: cz.tiles, density: cz.density });
    var opts = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: body };
    return api(CZ_URL, opts).then(function () {}, function (e) {
      cz.tiles = before.tiles;
      cz.density = before.density;
      toast((e && e.message) || 'Could not save the layout', 'bad');
      Studio.repaint('customize');
    });
  }

  function czToggle(el) {
    var id = el.getAttribute('data-key');
    var has = cz.tiles.indexOf(id) >= 0;
    var tiles = has ? cz.tiles.filter(function (t) { return t !== id; }) : cz.tiles.concat([id]);
    return czSave({ tiles: tiles, density: cz.density });
  }

  Studio.registerPage('customize', {
    deps: [],
    render: function () { return renderCustomize(); },
    onShow: function () { czLoad(); },
    actions: {
      'cz-toggle': czToggle,
      'cz-density': function (el) { return czSave({ tiles: cz.tiles, density: el.getAttribute('data-seg') }); },
      'cz-panel': function (el) { Studio.setRightPanel(el.checked); },
      'cz-theme': function (el) { Studio.setTheme(el.getAttribute('data-pill')); Studio.repaint('customize'); }
    }
  });
`;
