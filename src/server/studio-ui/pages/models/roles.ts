// Role table pieces for the Models page: pure string builders over the page data.
export const modelsRolesScript = String.raw`  var EFFORTS = ['low', 'medium', 'high', 'max'];
  var ROLE_JOB = { worker: 'Builds one task · its helper agents use this model too',
    architect: 'Designs contracts', pm: 'Runs the task loop', verifier: 'Checks finished work',
    explorer: 'Reports what exists', documenter: 'Writes the docs', researcher: 'Looks things up',
    triage: 'Sorts escalations' };
  var ROLES = ['architect', 'pm', 'worker', 'verifier', 'explorer', 'documenter', 'researcher', 'triage'];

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

  function firstOpen(m) {
    var found = null;
    (m.providers || []).forEach(function (p) {
      p.models.forEach(function (x) { if (!found && !x.locked) found = { provider: p.id, model: x.id }; });
    });
    return found;
  }

  // One issue per role whose chosen model is locked, from the live catalog.
  function lockedIssues(m) {
    var out = [];
    ROLES.forEach(function (role) {
      var v = roleValue(m, role);
      var found = findModel(m, v.provider, v.model);
      var p = providerOf(m, v.provider);
      if (!v.model || !p || (found && !found.locked)) return;
      out.push({ role: role, model: v.model, provider: v.provider, fallback: firstOpen(m),
        message: "You can't use " + v.model + '. nativ found no ' + p.label +
          " subscription or API key on this machine, so the " + role + " can't run on it." });
    });
    return out;
  }

  function issueFor(m, role) {
    return lockedIssues(m).filter(function (i) { return i.role === role; })[0] || null;
  }

  function modelOption(p, x, v) {
    var sel = p.id === v.provider && x.id === v.model ? ' selected' : '';
    var name = x.label || x.id;
    return '<option value="' + esc(p.id + '|' + x.id) + '"' + sel + (x.locked ? ' disabled' : '') + '>' +
      esc(x.locked ? name + ' (no access)' : name) + '</option>';
  }

  function modelSelect(m, role, v) {
    var groups = (m.providers || []).map(function (p) {
      return '<optgroup label="' + esc(p.label) + '">' +
        p.models.map(function (x) { return modelOption(p, x, v); }).join('') + '</optgroup>';
    }).join('');
    var unset = v.model ? '' : '<option value="" selected>Provider default</option>';
    var known = !v.model || findModel(m, v.provider, v.model);
    var cur = known ? '' : '<option value="' + esc(v.provider + '|' + v.model) + '" selected disabled>' +
      esc(v.model) + ' (no access)</option>';
    return '<select data-role="' + esc(role) + '" data-field="model" aria-label="Model for ' + esc(role) + '"' +
      (issueFor(m, role) ? ' aria-invalid="true"' : '') + '>' + unset + cur + groups + '</select>';
  }

  function effortLevels(m, v) {
    var found = findModel(m, v.provider, v.model);
    if (!found || !found.efforts || !found.efforts.length) return EFFORTS;
    return EFFORTS.filter(function (e) { return found.efforts.indexOf(e) >= 0; });
  }

  function effortSeg(m, role, v) {
    return '<div class="seg" role="group" aria-label="Effort for ' + esc(role) + '">' +
      effortLevels(m, v).map(function (e) {
        return '<button type="button" class="btn small" data-act="models-effort" data-role="' + esc(role) +
          '" data-val="' + e + '" aria-pressed="' + (v.effort === e) + '">' +
          e.charAt(0).toUpperCase() + e.slice(1) + '</button>';
      }).join('') + '</div>';
  }

  function lockedMsg(issue) {
    var use = issue.fallback ? '<button type="button" class="btn small" data-act="models-fallback" data-role="' +
      esc(issue.role) + '">Use ' + esc(issue.fallback.model) + ' instead</button>' : '';
    return '<p class="locked-msg" role="alert">' + esc(issue.message) + '</p><div class="locked-acts">' + use +
      '<a class="btn small" href="docs/provider-clis.md" target="_blank" rel="noreferrer">How to get access</a>' +
      '<span data-slot="connect" data-role="' + esc(issue.role) + '">' + connectSlot(m, issue.provider) +
      '</span></div>';
  }

  function roleRow(m, role) {
    var v = roleValue(m, role);
    var issue = issueFor(m, role);
    var chip = Studio.tiles.agentRow({ name: role, provider: v.provider, model: v.model || 'provider default',
      effort: v.effort });
    return '<tr' + (issue ? ' class="locked" aria-invalid="true"' : '') + ' data-role-row="' + esc(role) + '">' +
      '<td><strong>' + esc(role) + '</strong><div class="job">' + esc(ROLE_JOB[role] || '') + '</div></td>' +
      '<td>' + modelSelect(m, role, v) + (issue ? lockedMsg(issue) : '') + '</td>' +
      '<td>' + effortSeg(m, role, v) + '</td><td>' + chip + '</td></tr>';
  }

  function roleTable(m) {
    var rows = ROLES.map(function (r) { return roleRow(m, r); }).join('');
    return '<div class="table-wrap"><table><thead><tr><th>Role and job</th><th>Model</th><th>Effort</th>' +
      '<th>Provider · model · effort</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  }
`;
