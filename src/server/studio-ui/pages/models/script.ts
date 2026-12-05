// Models and providers page: provider cards, role table and the settings area.
import { modelsRolesScript } from './roles.js';
import { modelsConnectScript } from './connect.js';
import { modelsProvidersScript } from './providers.js';
import { modelsSettingsScript } from './settings.js';

export const modelsScript = String.raw`  var esc = Studio.ui.esc;
` + modelsRolesScript + modelsConnectScript + modelsProvidersScript + modelsSettingsScript + String.raw`
  var m = { providers: [], settings: null, defaults: {}, draft: {}, nums: {}, serverIssues: [], hints: [], more: false, picked: null, saveError: '',
    error: '', busy: false, allow: null };
  function allowValue() {
    if (m.allow !== null) return m.allow;
    return !!getPath(m.settings, 'routing.allowStrongerModel');
  }

  function saveState() {
    var n = lockedIssues(m).length;
    if (m.busy) return { label: 'Saving...', off: true };
    if (n) return { label: 'Fix ' + n + ' locked model' + (n === 1 ? '' : 's') + ' to save', off: true };
    if (pendingRoles(m).length) return { label: 'Checking...', off: true };
    return { label: 'Save team', off: false };
  }

  function saveBar() {
    if (!hasSessionKey()) return '';
    var st = saveState();
    return '<button type="button" class="mfoot-refresh" data-act="models-refresh">Refresh model list</button>' +
      '<button type="button" class="mfoot-save' + (st.off ? ' is-off' : '') + '" data-act="models-save"' +
      (st.off ? ' aria-disabled="true"' : '') + '>' + esc(st.label) + '</button>';
  }

  function footArea() {
    return '<div class="mfoot"><label class="mfoot-allow"><input type="checkbox" data-field="allow"' +
      (allowValue() ? ' checked' : '') + '> Let complex tasks ask for a stronger model from the same provider' +
      '</label><span class="mfoot-note">Models marked "no access" are locked: nativ found no subscription or ' +
      'API key for their provider.</span>' + saveBar() + '</div>';
  }

  function serverIssueList() {
    if (!m.serverIssues.length) return '';
    return '<ul class="locked-msg" role="alert">' + m.serverIssues.map(function (i) {
      return '<li>' + esc(i.message) + '</li>';
    }).join('') + '</ul>';
  }

  function modelsHead() {
    return Studio.ui.pageHeader({ title: 'Models & providers', sub: 'Each role picks a provider, a model and ' +
      'an effort level. Lists come from your own sign-ins and keys, not from nativ\'s code.' });
  }

  function rolesPart() {
    if (m.error && !m.settings) {
      return '<p class="bad" role="alert">' + esc(m.error) +
        '</p><button type="button" class="btn" data-act="models-retry">Retry</button>';
    }
    if (!m.settings) return '<div class="skeleton"></div>';
    return '<section class="mroles" aria-label="Roles">' + roleTable(m) + footArea() + '</section>' +
      serverIssueList() + saveErrorLine() + moreArea();
  }

  function renderModels() {
    return '<div class="models">' + modelsHead() + cardsHtml() + rolesPart() + '</div>';
  }

  function refreshAll() {
    return Promise.all(FAMILIES.map(function (row) { return checkFamily(row[0], true); }));
  }

  // The role an Agents card asked to change gets focus once its row exists.
  function focusRole() {
    var role = Studio.state.modelsRole;
    var el = role ? document.querySelector('#panel-models select[data-role="' + role + '"]') : null;
    if (!el) return;
    Studio.state.modelsRole = null;
    m.picked = role;
    var row = el.closest('[data-role-row]');
    if (row) row.classList.add('is-picked');
    el.scrollIntoView();
    el.focus();
  }

  function loadModels() {
    return api('/api/pipeline/settings').then(function (r) {
      m.settings = r.settings;
      m.defaults = r.defaults || {};
      m.hints = r.issues || [];
      m.error = '';
    }, function (e) {
      m.error = e.message || 'Request failed';
    }).then(function () { Studio.repaint('models'); focusRole(); });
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

  function resetDraft() { m.draft = {}; m.nums = {}; m.allow = null; m.serverIssues = []; m.saveError = ''; }

  function saveErrorLine() {
    if (!m.saveError) return '';
    return '<p class="locked-msg" role="alert">' + esc(m.saveError) + '</p>';
  }

  // The refusal error has no issues list; the settings GET returns it.
  function loadServerIssues() {
    return api('/api/pipeline/settings').then(function (body) {
      m.serverIssues = body.issues || [];
    }, function (e) { toast('Could not load the locked models: ' + e.message); });
  }

  function saveModels() {
    if (m.busy || lockedIssues(m).length || pendingRoles(m).length) return;
    m.saveError = '';
    m.busy = true;
    Studio.repaint('models');
    return api('/api/pipeline/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ settings: buildPatch() }) }).then(function () {
      resetDraft();
      toast('Team saved', 'ok');
      return loadModels();
    }, function (e) {
      if (e.code === 'LOCKED_MODEL') return loadServerIssues();
      m.saveError = 'Could not save the team: ' + e.message;
      toast(m.saveError);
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

  // A provider answering changes the role selects; repaint them in place unless one has focus.
  var rolesPainted = '';
  function paintRoles() {
    var panel = document.getElementById('panel-models');
    var el = panel ? panel.querySelector('.mroles') : null;
    if (!el || !m.settings || Studio.state.view !== 'models') return;
    syncProviders();
    var html = roleTable(m) + footArea();
    if (html === rolesPainted) return;
    if (el.contains(document.activeElement)) return;
    rolesPainted = html;
    el.innerHTML = html;
  }
  if (Studio.onPaint) Studio.onPaint(paintRoles);

  Studio.registerPage('models', {
    deps: [],
    render: function () { return renderModels(); },
    onShow: function () { startFamilies(); fetchPipeline(['agents']); return loadModels(); },
    actions: {
      'models-effort': function (el) {
        draftRole(el.getAttribute('data-role'), 'effort', el.getAttribute('data-val'));
        Studio.repaint('models');
      },
      'models-more': function () { m.more = !m.more; Studio.repaint('models'); },
      'models-tier1': function () { if (Studio.openTier1) Studio.openTier1(); },
      'models-row-access': function (el) {
        var f = el.getAttribute('data-family');
        if (!famView.open[f]) toggleAccess(f);
        var card = document.querySelector('#panel-models [data-family="' + f + '"].fam-card');
        if (card) card.scrollIntoView();
      },
      'models-fallback': function (el) { useFallback(el.getAttribute('data-role')); },
      'models-refresh': function () { return refreshAll(); },
      'models-recheck': function (el) { return checkFamily(el.getAttribute('data-family'), true); },
      'models-retry-family': function (el) { return checkFamily(el.getAttribute('data-family'), false); },
      'models-access': function (el) { toggleAccess(el.getAttribute('data-family')); },
      'models-save': function () { return saveModels(); },
      'models-retry': function () { return loadModels(); },
      'models-connect': function (el) { return startCli(el.getAttribute('data-provider')); },
      'models-save-key': function (el) { return saveKey(el); },
      'models-disconnect': function (el) { return disconnectKey(el); },
      'models-change': onChange
    }
  });
`;
