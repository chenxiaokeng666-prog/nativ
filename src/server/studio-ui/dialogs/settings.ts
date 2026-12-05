// The Settings dialog: every number setting with its default and Save. Opens from Ctrl K.
export const settingsDialogCss = String.raw`
#settings-dialog .settings-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
#settings-dialog .settings-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; }
#settings-dialog .settings-grid .default { font-weight: 400; font-size: 12px; color: var(--muted); }
#settings-dialog .settings-error { color: var(--danger); font-size: 13px; margin: 0 0 8px; }
@media (max-width: 560px) { #settings-dialog .settings-grid { grid-template-columns: 1fr; } }
`;

export const settingsDialogMarkup = String.raw`
<dialog id="settings-dialog" aria-labelledby="settings-title">
  <form class="modal" method="dialog" id="settings-form">
    <h2 id="settings-title">Settings</h2>
    <p class="lead">Number settings for the queue, checks, limits and benchmarks. Empty keeps the default.</p>
    <div class="settings-grid" id="settings-fields"></div>
    <p class="settings-error" id="settings-error" role="alert" hidden></p>
    <div class="modal-foot">
      <button class="btn" value="close" type="submit">Close</button>
      <button class="btn primary" type="button" id="settings-save">Save</button>
    </div>
  </form>
</dialog>
`;

export const settingsDialogScript = String.raw`  // ─── Settings dialog ───────────────────────────────────────────────────────
  var SETTINGS_FIELDS = [
    ['queue.concurrency', 'Agents at once'],
    ['checks.timeoutSeconds', 'Check timeout (seconds)'],
    ['review.timeoutSeconds', 'Review timeout (seconds)'],
    ['limits.cooldownMinutes.default', 'Cooldown after a limit (minutes)'],
    ['activity.retainDays', 'Keep activity (days)'],
    ['benchmarks.targets.firstTryRate', 'Target: first-try rate'],
    ['benchmarks.targets.fixAttempts', 'Target: fix attempts'],
    ['benchmarks.targets.minutesToVerified', 'Target: minutes to verified'],
    ['benchmarks.targets.scopeViolations', 'Target: scope violations']
  ];
  var sd = { settings: null, defaults: {}, busy: false, opener: null };

  function sdGet(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  function sdSet(obj, path, value) {
    var keys = path.split('.');
    var last = keys.pop();
    var at = keys.reduce(function (o, k) { o[k] = o[k] || {}; return o[k]; }, obj);
    at[last] = value;
  }

  function sdField(f) {
    var cur = sdGet(sd.settings, f[0]);
    var def = sdGet(sd.defaults, f[0]);
    return '<label>' + esc(f[1]) + '<input type="number" data-path="' + esc(f[0]) +
      '" value="' + esc(cur === undefined ? '' : cur) + '"><span class="default">Default: ' +
      esc(def === undefined ? 'not set' : def) + '</span></label>';
  }

  function sdPaint() {
    $('settings-fields').innerHTML = SETTINGS_FIELDS.map(sdField).join('');
    var save = $('settings-save');
    save.hidden = !Studio.hasKey();
    save.disabled = sd.busy;
    save.textContent = sd.busy ? 'Saving...' : 'Save';
  }

  function sdShowError(text) {
    $('settings-error').hidden = !text;
    $('settings-error').textContent = text;
  }

  function sdPatch() {
    var patch = {};
    $('settings-fields').querySelectorAll('input[data-path]').forEach(function (input) {
      if (input.value === '') return;
      sdSet(patch, input.getAttribute('data-path'), Number(input.value));
    });
    return patch;
  }

  function sdSave() {
    if (sd.busy || !Studio.hasKey()) return;
    var patch = sdPatch();
    var kept = {};
    $('settings-fields').querySelectorAll('input[data-path]').forEach(function (i) { kept[i.dataset.path] = i.value; });
    sdShowError('');
    sd.busy = true;
    $('settings-save').disabled = true;
    $('settings-save').textContent = 'Saving...';
    api('/api/pipeline/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: patch }) }).then(function () {
      sd.busy = false;
      toast('Settings saved', 'ok');
      $('settings-dialog').close();
    }, function (e) {
      sd.busy = false;
      sdPaint();
      Object.keys(kept).forEach(function (p) {
        var el = $('settings-fields').querySelector('input[data-path="' + p + '"]');
        if (el) el.value = kept[p];
      });
      sdShowError('Could not save the settings: ' + e.message);
    });
  }

  Studio.openSettings = function () {
    sd.opener = document.activeElement;
    sdShowError('');
    api('/api/pipeline/settings').then(function (r) {
      sd.settings = r.settings || {};
      sd.defaults = r.defaults || {};
      sdPaint();
      openDialog($('settings-dialog'));
      $('settings-fields').querySelector('input').focus();
    }, function (e) { toast('Could not load the settings: ' + e.message); });
  };

  $('settings-save').addEventListener('click', sdSave);
  $('settings-dialog').addEventListener('close', function () {
    if (sd.opener && sd.opener.focus) sd.opener.focus();
  });

  Studio.commands.add({
    id: 'settings', label: 'Settings', words: 'settings number concurrency timeout cooldown retention benchmark',
    needsKey: true,
    enabled: function () { return true; },
    run: function () { Studio.openSettings(); },
  });
`;
