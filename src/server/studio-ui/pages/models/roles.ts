import { ROLE_TABLE } from '../../../../modules/state/index.js';

// Role table pieces for the Models page: pure string builders over the page data.
function harnessRoles(): string[] {
  return ROLE_TABLE.filter((r) => r.kind === 'harness').map((r) => r.id);
}

function roleJobs(): Record<string, string> {
  const jobs: Record<string, string> = {};
  for (const r of ROLE_TABLE) {
    if (r.studioLabel) jobs[r.id] = r.studioLabel;
  }
  jobs.worker += ' · its helper agents use this model too';
  return jobs;
}

export const modelsRolesScript = String.raw`  var EFFORTS = ['low', 'medium', 'high', 'max'];
  var ROLE_JOB = ${JSON.stringify(roleJobs())};
  var ROLES = ${JSON.stringify(harnessRoles())};

  function providerOf(m, id) {
    return (m.providers || []).filter(function (x) { return x.id === id; })[0] || null;
  }

  function findModel(m, provider, model) {
    var p = providerOf(m, provider);
    if (!p) return null;
    return p.models.filter(function (x) { return x.id === model; })[0] || null;
  }

  function roleValue(m, role) {
    var saved = (m.settings.roles || {})[role] || {};
    var edit = m.draft[role] || {};
    var pick = function (k) { return edit[k] !== undefined ? edit[k] : saved[k]; };
    return { provider: pick('provider') || 'claude-cli', model: pick('model') || '', effort: pick('effort') || '' };
  }

  // "<family> · <model id without the family prefix>": the family word, then the rest of the id.
  function modelName(providerId, modelId) {
    var family = Studio.names.provider(providerId).toLowerCase();
    return family + ' · ' + String(modelId).replace(new RegExp('^' + family + '-'), '');
  }

  function familyWord(providerId) { return Studio.names.provider(providerId); }

  // A provider is checking until it answers or fails; its models are not known before that.
  function providerPending(m, id) {
    return !providerOf(m, id) && !(pipe.providerErrors && pipe.providerErrors[id]);
  }

  function pendingRoles(m) {
    return ROLES.filter(function (role) {
      var v = roleValue(m, role);
      return v.model && providerPending(m, v.provider);
    });
  }

  function firstOpen(m) {
    var found = null;
    (m.providers || []).forEach(function (p) {
      p.models.forEach(function (x) { if (!found && !x.locked) found = { provider: p.id, model: x.id }; });
    });
    return found;
  }

  // The server names the fallback it prefers for a locked role; else the first open model.
  function fallbackFor(m, role, v) {
    var hint = (m.hints || []).filter(function (h) {
      return h.role === role && h.provider === v.provider && h.model === v.model;
    })[0];
    return (hint && hint.fallback) || firstOpen(m);
  }

  // One issue per role whose chosen model is locked, from the live catalog.
  function lockedIssues(m) {
    var out = [];
    ROLES.forEach(function (role) {
      var v = roleValue(m, role);
      var found = findModel(m, v.provider, v.model);
      var p = providerOf(m, v.provider);
      if (!v.model || !p || (found && !found.locked)) return;
      out.push({ role: role, model: v.model, provider: v.provider, fallback: fallbackFor(m, role, v),
        message: modelName(v.provider, v.model) });
    });
    return out;
  }

  function issueFor(m, role) {
    return lockedIssues(m).filter(function (i) { return i.role === role; })[0] || null;
  }

  function modelOption(p, x, v) {
    var sel = p.id === v.provider && x.id === v.model ? ' selected' : '';
    var name = modelName(p.id, x.id);
    return '<option value="' + esc(p.id + '|' + x.id) + '"' + sel + (x.locked ? ' disabled' : '') + '>' +
      esc(x.locked ? name + ' (no access)' : name) + '</option>';
  }

  // The saved model stays visible while its provider is checking or when the catalog lacks it.
  function savedOption(m, v) {
    if (!v.model) return '<option value="" selected>Provider default</option>';
    if (findModel(m, v.provider, v.model)) return '';
    var name = modelName(v.provider, v.model);
    var word = providerPending(m, v.provider) ? ' · Checking...' : ' (no access)';
    return '<option value="' + esc(v.provider + '|' + v.model) + '" selected disabled>' + esc(name + word) +
      '</option>';
  }

  function modelSelect(m, role, v) {
    var groups = (m.providers || []).map(function (p) {
      return '<optgroup label="' + esc(p.label) + '">' +
        p.models.map(function (x) { return modelOption(p, x, v); }).join('') + '</optgroup>';
    }).join('');
    var id = 'models-' + esc(role);
    return '<label class="mrole-label" for="' + id + '">Model for ' + esc(Studio.names.role(role)) + '</label>' +
      '<select id="' + id + '" class="mrole-select" data-role="' + esc(role) + '" data-field="model"' +
      (issueFor(m, role) ? ' aria-invalid="true" aria-describedby="models-err-' + esc(role) + '"' : '') + '>' +
      savedOption(m, v) + groups + '</select>';
  }

  function effortLevels(m, v) {
    var found = findModel(m, v.provider, v.model);
    if (!found || !found.efforts || !found.efforts.length) return EFFORTS;
    return EFFORTS.filter(function (e) { return found.efforts.indexOf(e) >= 0; });
  }

  function effortSeg(m, role, v) {
    return '<div class="mrole-seg" role="radiogroup" aria-label="Effort for ' + esc(Studio.names.role(role)) +
      '">' + effortLevels(m, v).map(function (e) {
        return '<button type="button" role="radio" class="mrole-level" data-act="models-effort" data-role="' +
          esc(role) + '" data-val="' + e + '" aria-checked="' + (v.effort === e) + '">' +
          e.charAt(0).toUpperCase() + e.slice(1) + '</button>';
      }).join('') + '</div>';
  }

  // Average spend per finished task of the role; the Agents stats hold one total per role.
  function estPerTask(role) {
    var list = (typeof pipe !== 'undefined' && pipe.agents && pipe.agents.agents) || [];
    var mine = list.filter(function (a) { return a.role === role && a.stats && a.stats.costUsd != null; })[0];
    if (!mine) return 'unknown';
    var count = mine.stats.tasks || mine.stats.runs;
    if (!count) return 'unknown';
    return Studio.fmt.money(mine.stats.costUsd / count);
  }

  function lockedBlock(m, issue) {
    var word = Studio.names.role(issue.role);
    var use = issue.fallback ? '<button type="button" class="mrole-use" data-act="models-fallback" data-role="' +
      esc(issue.role) + '">Use ' + esc(modelName(issue.fallback.provider, issue.fallback.model)) +
      ' instead</button>' : '';
    return '<div class="mrole-err" id="models-err-' + esc(issue.role) + '" role="alert">' +
      Studio.ui.line('lock', 20) + '<div class="mrole-msg"><strong>' + esc("You can't use " + issue.message + '.') +
      '</strong><span> ' + esc('nativ found no ' + familyWord(issue.provider) + ' subscription or API key on ' +
      "this machine, so the " + word + " can't run on it.") + '</span></div><div class="mrole-acts">' + use +
      '<button type="button" class="mrole-access" data-act="models-row-access" data-family="' +
      esc(Studio.names.provider(issue.provider).toLowerCase()) + '">How to get access</button></div></div>';
  }

  function roleRow(m, role) {
    var v = roleValue(m, role);
    var issue = issueFor(m, role);
    var picked = m.picked === role ? ' is-picked' : '';
    return '<div class="mrole-wrap' + picked + '" data-role-row="' + esc(role) + '">' +
      '<div class="mrole-row"><div><div class="mrole-name">' + esc(Studio.names.role(role)) + '</div>' +
      '<div class="mrole-job">' + esc(ROLE_JOB[role] || '') + '</div></div><div>' + modelSelect(m, role, v) +
      '</div>' + effortSeg(m, role, v) + '<div class="mrole-est">' + esc(estPerTask(role)) + '</div></div>' +
      (issue ? lockedBlock(m, issue) : '') + '</div>';
  }

  function roleTable(m) {
    return '<div class="mrole-head"><span>Role</span><span>Model</span><span>Effort</span>' +
      '<span class="mrole-est">Est. / task</span></div>' + ROLES.map(function (r) { return roleRow(m, r); }).join('');
  }
`;
