// Customize page: tile toggles, live preview and density; saves through the home layout route.
export const customizeScript = String.raw`
  var CZ_URL = '/api/pipeline/studio/home';
  var CZ_TILES = [['agents', 'Live agents', 'span2'], ['usage', 'Usage window', ''],
    ['first', 'Passed first try', ''], ['milestone', 'Milestone', ''], ['spend', 'Spend this week', ''],
    ['mix', 'Model mix today', ''], ['feed', 'Just happened', 'span2'], ['worktrees', 'Worktrees', '']];
  var cz = { tiles: [], density: 'comfortable', error: '', saving: false };

  function czCheck(t) {
    var on = cz.tiles.indexOf(t[0]) >= 0;
    return '<label><input type="checkbox" data-act="cz-toggle" data-key="' + t[0] + '"' +
      (on ? ' checked' : '') + '> ' + esc(t[1]) + '</label>';
  }

  function czPreviewTile(id) {
    var t = CZ_TILES.filter(function (x) { return x[0] === id; })[0];
    if (!t) return '';
    return '<div class="cz-tile ' + t[2] + '">' + esc(t[1]) + '</div>';
  }

  function czDensityBtn(d) {
    return '<button type="button" class="chip" data-act="cz-density" data-key="' + d +
      '" aria-pressed="' + (cz.density === d) + '">' + d + '</button>';
  }

  function renderCustomize() {
    var err = cz.error ? '<p class="bad" role="alert">' + esc(cz.error) + '</p>' : '';
    return '<div class="cz"><h1>Customize home</h1>' + err +
      '<div class="cz-list">' + CZ_TILES.map(czCheck).join('') + '</div>' +
      '<div class="cz-density">' + ['comfortable', 'compact'].map(czDensityBtn).join('') + '</div>' +
      '<div class="cz-preview ' + cz.density + '">' + cz.tiles.map(czPreviewTile).join('') + '</div>' +
      '<div class="cz-acts"><button type="button" class="btn primary" data-act="cz-save"' +
      (cz.saving ? ' disabled' : '') + '>' + (cz.saving ? 'Saving...' : 'Save') + '</button>' +
      '<button type="button" class="btn" data-act="cz-cancel">Cancel</button></div></div>';
  }

  function czLoad() {
    return api(CZ_URL).then(function (b) {
      cz.tiles = b.tiles.slice();
      cz.density = b.density;
      cz.error = '';
    }, function (e) {
      cz.error = e.message || 'Could not load the layout';
    }).then(function () { Studio.repaint('customize'); });
  }

  function czSave() {
    cz.saving = true;
    Studio.repaint('customize');
    var body = JSON.stringify({ tiles: cz.tiles, density: cz.density });
    var opts = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: body };
    return api(CZ_URL, opts).then(function () {
      cz.saving = false;
      toast('Home layout saved.', 'ok');
      Studio.go('home');
    }, function (e) {
      cz.saving = false;
      cz.error = e.message || 'Could not save the layout';
      Studio.repaint('customize');
    });
  }

  function czToggle(el) {
    var id = el.getAttribute('data-key');
    var has = cz.tiles.indexOf(id) >= 0;
    cz.tiles = has ? cz.tiles.filter(function (t) { return t !== id; }) : cz.tiles.concat([id]);
    Studio.repaint('customize');
  }

  Studio.registerPage('customize', {
    deps: [],
    render: function () { return renderCustomize(); },
    onShow: function () { czLoad(); },
    actions: {
      'cz-toggle': czToggle,
      'cz-density': function (el) { cz.density = el.getAttribute('data-key'); Studio.repaint('customize'); },
      'cz-save': czSave,
      'cz-cancel': function () { Studio.go('home'); }
    }
  });
`;
