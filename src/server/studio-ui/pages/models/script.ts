// Models and providers page: provider cards, role table and the settings area.
import { modelsRolesScript } from './roles.js';
import { modelsConnectScript } from './connect.js';

export const modelsScript = String.raw`  var esc = Studio.ui.esc;
` + modelsRolesScript + modelsConnectScript + String.raw`
  var m = { providers: null, settings: null, defaults: {}, draft: {}, nums: {}, serverIssues: [],
    error: '', busy: false, allow: null };
  var NUM_FIELDS = [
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

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }

  function setPath(obj, path, value) {
    var keys = path.split('.');
    var last = keys.pop();
    var at = keys.reduce(function (o, k) { o[k] = o[k] || {}; return o[k]; }, obj);
    at[last] = value;
  }

  function providerCard(p) {
    var ok = p.state === 'connected';
    var days = p.expiresAt ? Math.ceil((Date.parse(p.expiresAt) - Date.now()) / 86400000) : null;
    var word = ok ? 'Connected' : 'Not signed in';
    if (ok && days !== null && days >= 0) word = 'Expires in ' + days + ' days';
    var action = ok ? '<button type="button" class="btn small" data-act="models-refresh">Re-check</button>'
      : '<a class="btn small" href="docs/provider-clis.md" target="_blank" rel="noreferrer">How to get access</a>';
    return '<article class="prov-card" data-provider="' + esc(p.id) + '"><strong>' + esc(p.label) + '</strong>' +
      '<span class="via">' + esc(p.via || '') + '</span><span class="state" data-tone="' + (ok ? 'ok' : 'warn') +
      '">' + esc(word) + '</span><span class="found">' + p.models.length + ' models found</span>' + action +
      '<span data-slot="connect" data-provider="' + esc(p.id) + '">' + connectSlot(m, p.id) +
      '</span></article>';
  }

  function numField(path, label) {
    var edit = m.nums[path];
    var cur = edit !== undefined ? edit : getPath(m.settings, path);
    var def = getPath(m.defaults, path);
    var shown = cur === undefined ? '' : cur;
    return '<label>' + esc(label) + '<input type="number" data-field="num" data-path="' + esc(path) +
      '" value="' + esc(shown) + '"><span class="default">Default: ' + esc(def === undefined ? 'not set' : def) +
      '</span></label>';
  }

  function allowValue() {
    if (m.allow !== null) return m.allow;
    return !!getPath(m.settings, 'routing.allowStrongerModel');
  }

  function settingsArea() {
    var toggle = '<label><span><input type="checkbox" data-field="allow"' + (allowValue() ? ' checked' : '') +
      '> Let complex tasks ask for a stronger model from the same provider</span>' +
      '<span class="default">Default: ' + esc(getPath(m.defaults, 'routing.allowStrongerModel') ? 'on' : 'off') +
      '</span></label>';
    return '<h2>Settings</h2><div class="settings">' + toggle +
      NUM_FIELDS.map(function (f) { return numField(f[0], f[1]); }).join('') + '</div>';
  }

  function saveBar() {
    var n = lockedIssues(m).length;
    var blocked = n > 0;
    var label = blocked ? 'Fix ' + n + ' locked model' + (n === 1 ? '' : 's') + ' to save' : 'Save team';
    return '<div class="bar"><button type="button" class="btn" data-act="models-refresh">Refresh model list</button>' +
      '<button type="button" class="btn primary" data-act="models-save"' + (blocked || m.busy ? ' disabled' : '') +
      '>' + esc(label) + '</button></div>';
  }

  function serverIssueList() {
    if (!m.serverIssues.length) return '';
    return '<ul class="locked-msg" role="alert">' + m.serverIssues.map(function (i) {
      return '<li>' + esc(i.message) + '</li>';
    }).join('') + '</ul>';
  }

  function modelsHead() {
    return '<div class="page-head"><h1>Models &amp; providers</h1><p>Each role picks a provider, a model and ' +
      'an effort level. Lists come from your own sign-ins and keys, not from nativ\'s code.</p></div>';
  }

  function renderModels() {
    if (m.error && !m.settings) {
      return '<div class="models">' + modelsHead() + '<p class="bad" role="alert">' + esc(m.error) +
        '</p><button type="button" class="btn" data-act="models-retry">Retry</button></div>';
    }
    if (!m.settings || !m.providers) {
      return '<div class="models">' + modelsHead() + '<div class="skeleton"></div></div>';
    }
    return '<div class="models">' + modelsHead() + '<div class="prov-grid">' + m.providers.map(providerCard).join('') +
      '</div>' + roleTable(m) + serverIssueList() +
      '<p class="foot-note">Models marked "no access" are locked: nativ found no subscription or API key ' +
      'for their provider.</p>' + settingsArea() + saveBar() + '</div>';
  }

  function loadModels(refresh) {
    var provReq = refresh ? { method: 'POST' } : undefined;
    var provUrl = '/api/pipeline/providers' + (refresh ? '/refresh' : '');
    return Promise.all([api(provUrl, provReq), api('/api/pipeline/settings')]).then(function (r) {
      m.providers = r[0].providers;
      m.settings = r[1].settings;
      m.defaults = r[1].defaults || {};
      m.error = '';
    }, function (e) {
      m.error = e.message || 'Request failed';
    }).then(function () { Studio.repaint('models'); });
  }

  function buildPatch() {
    var patch = {};
    Object.keys(m.draft).forEach(function (role) {
      Object.keys(m.draft[role]).forEach(function (k) { setPath(patch, 'roles.' + role + '.' + k, m.draft[role][k]); });
    });
    Object.keys(m.nums).forEach(function (path) { setPath(patch, path, m.nums[path]); });
    if (m.allow !== null) setPath(patch, 'routing.allowStrongerModel', m.allow);
    return patch;
  }

  function resetDraft() { m.draft = {}; m.nums = {}; m.allow = null; m.serverIssues = []; }

  // The refusal error has no issues list; the settings GET returns it.
  function loadServerIssues() {
    return api('/api/pipeline/settings').then(function (body) {
      m.serverIssues = body.issues || [];
    }, function (e) { toast('Could not load the locked models: ' + e.message); });
  }

  function saveModels() {
    if (m.busy || lockedIssues(m).length) return;
    m.busy = true;
    Studio.repaint('models');
    return api('/api/pipeline/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: buildPatch() }) }).then(function () {
      resetDraft();
      toast('Team saved', 'ok');
      return loadModels(false);
    }, function (e) {
      if (e.code === 'LOCKED_MODEL') return loadServerIssues();
      toast('Could not save the team: ' + e.message);
    }).then(function () {
      m.busy = false;
      Studio.repaint('models');
    });
  }

  function draftRole(role, key, value) {
    m.draft[role] = m.draft[role] || {};
    m.draft[role][key] = value;
    m.serverIssues = [];
  }

  function pickModel(role, value) {
    var parts = value.split('|');
    draftRole(role, 'provider', parts[0]);
    draftRole(role, 'model', parts.slice(1).join('|'));
    var found = findModel(m, parts[0], parts.slice(1).join('|'));
    var cur = roleValue(m, role).effort;
    if (cur && found && found.efforts && found.efforts.indexOf(cur) < 0) draftRole(role, 'effort', null);
    Studio.repaint('models');
  }

  function useFallback(role) {
    var issue = issueFor(m, role);
    if (!issue || !issue.fallback) return;
    pickModel(role, issue.fallback.provider + '|' + issue.fallback.model);
  }

  function onChange(el) {
    var field = el.getAttribute('data-field');
    if (field === 'model') pickModel(el.getAttribute('data-role'), el.value);
    if (field === 'num') { m.nums[el.getAttribute('data-path')] = Number(el.value); Studio.repaint('models'); }
    if (field === 'allow') { m.allow = el.checked; Studio.repaint('models'); }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('change', function (e) {
      if (e.target.closest && e.target.closest('#panel-models')) onChange(e.target);
    });
  }

  Studio.registerPage('models', {
    deps: [],
    render: function () { return renderModels(); },
    onShow: function () { loadModels(false); },
    actions: {
      'models-effort': function (el) {
        draftRole(el.getAttribute('data-role'), 'effort', el.getAttribute('data-val'));
        Studio.repaint('models');
      },
      'models-fallback': function (el) { useFallback(el.getAttribute('data-role')); },
      'models-refresh': function () { return loadModels(true); },
      'models-save': function () { return saveModels(); },
      'models-retry': function () { return loadModels(false); },
      'models-connect': function (el) { return startCli(el.getAttribute('data-provider')); },
      'models-save-key': function (el) { return saveKey(el); },
      'models-disconnect': function (el) { return disconnectKey(el); },
      'models-change': onChange
    }
  });
`;
