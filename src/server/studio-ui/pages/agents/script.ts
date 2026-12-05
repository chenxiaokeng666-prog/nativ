// Agents page: one card per live run or idle role, from the shared live slice pipe.agents.
export const agentsScript = String.raw`  var esc = Studio.ui.esc;
  var agentsView = { filter: 'all' };
  var STATE_WORD = { working: 'Working', checking: 'Checking', waiting: 'Waiting on you', paused: 'Paused',
    idle: 'Idle' };
  var STATE_INK = { working: 'var(--run)', checking: 'var(--run)', waiting: 'var(--warn)',
    paused: 'var(--warn)', idle: 'var(--fg-3)' };
  var SPEND_TITLE = 'Estimated from token use at API prices';

  function isLive(a) { return a.state !== 'idle'; }

  function agentCounts(list) {
    var live = list.filter(isLive).length;
    return { all: list.length, working: live, idle: list.length - live };
  }

  function agentFilter(list, filter) {
    if (filter === 'working') return list.filter(isLive);
    if (filter === 'idle') return list.filter(function (a) { return !isLive(a); });
    return list;
  }

  function cardName(a) {
    var name = Studio.names.role(a.role);
    return a.taskId ? name + ' · ' + a.taskId : name;
  }

  function stateWord(a) {
    var word = STATE_WORD[a.state] || a.state;
    return a.state === 'working' && a.step ? word + ' · step ' + a.step : word;
  }

  function doingLine(a) {
    if (a.state === 'idle' || !a.doing) return Studio.names.roleJob(a.role);
    return a.doing;
  }

  function chip(text) { return '<span class="agent-chip">' + esc(text) + '</span>'; }

  function chipsFor(a) {
    var parts = [];
    if (a.provider) parts.push(chip(a.provider));
    if (a.model) parts.push(chip(Studio.names.model(a.model)));
    if (a.effort && Studio.names.effort(a.effort) !== Studio.names.unknown) {
      parts.push(chip(Studio.names.effort(a.effort)));
    }
    if (!parts.length) return chip('model not recorded');
    return parts.join('');
  }

  function statCell(value, label, title) {
    var attr = title ? ' title="' + esc(title) + '"' : '';
    return '<div' + attr + '><div class="agent-stat-value">' + esc(value) + '</div>' +
      '<div class="agent-stat-label">' + esc(label) + '</div></div>';
  }

  function statsGrid(a) {
    var s = a.stats || {};
    var runsOnly = !s.tasks && s.runs > 0;
    var first = statCell(runsOnly ? String(s.runs) : String(s.tasks || 0), runsOnly ? 'runs' : 'tasks');
    var rate = s.firstTryRate == null ? '-' : Studio.fmt.pct(s.firstTryRate);
    var spend = s.costUsd == null ? '-' : Studio.fmt.money(s.costUsd);
    return '<div class="agent-stats">' + first + statCell(rate, 'first try') +
      statCell(spend, 'spend', SPEND_TITLE) + '</div>';
  }

  function withTitle(button, title) {
    return button.replace('<button ', '<button title="' + esc(title) + '" ');
  }

  function cardActions(a) {
    var transcript = Studio.ui.button({ text: 'Transcript', variant: 'primary', size: 'sm',
      disabled: !a.runId, data: { name: 'act', value: 'agents-transcript' } });
    if (!a.runId) transcript = withTitle(transcript, 'This agent has no recorded run yet');
    var model = Studio.ui.button({ text: 'Change model', size: 'sm',
      data: { name: 'act', value: 'agents-model' } });
    return '<div class="agent-acts">' + transcript + model + '</div>';
  }

  function agentCard(a) {
    var tint = Studio.names.tint(a.provider || a.model);
    if (a.state === 'idle') tint = { color: 'var(--fg-2)', bg: 'var(--surface-2)' };
    var avatar = '<div class="agent-avatar-lg" style="background:' + tint.bg + ';color:' + tint.color + '">' +
      esc(Studio.names.avatar(a.role)) + '</div>';
    var state = '<div class="agent-state" style="color:' + (STATE_INK[a.state] || 'var(--fg-3)') + '">● ' +
      esc(stateWord(a)) + '</div>';
    return '<section class="agent-card" data-agent="' + esc(a.key) + '" data-run="' + esc(a.runId || '') +
      '" data-task-id="' + esc(a.taskId || '') + '" data-role="' + esc(a.role) + '"><div class="agent-top">' +
      avatar + '<div class="agent-who"><div class="agent-title">' + esc(cardName(a)) + '</div>' + state +
      '</div></div><div class="agent-doing">' + esc(doingLine(a)) + '</div><div class="agent-chips">' +
      chipsFor(a) + '</div>' + statsGrid(a) + cardActions(a) + '</section>';
  }

  function footNote(n) {
    if (!n) return '';
    var icon = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle>' +
      '<path d="M12 8v5M12 16v.5"></path></svg>';
    return '<section class="agents-foot">' + icon + '<div class="agents-foot-text"><strong>' + n +
      ' older tasks show as "Not recorded".</strong> They finished before nativ began logging who did the ' +
      'work, so no agent is credited. Tasks that haven\'t started don\'t appear here at all.</div>' +
      '<button type="button" class="agents-foot-link" data-act="agents-bench">See in Benchmarks →</button>' +
      '</section>';
  }

  function agentsHead(pills) {
    return Studio.ui.pageHeader({ title: 'Agents', actions: pills,
      sub: 'Every agent has a role, a provider and a model. Nothing runs as "unknown".' });
  }

  function filterPills(list) {
    var c = agentCounts(list);
    var items = [{ id: 'all', label: 'All', count: c.all }, { id: 'working', label: 'Working', count: c.working },
      { id: 'idle', label: 'Idle', count: c.idle }];
    return Studio.ui.pills(items, agentsView.filter).replace(/data-pill=/g, 'data-act="agents-filter" data-pill=');
  }

  function renderAgents() {
    var data = pipe.agents;
    if (pipe.errors.agents && !data.agents.length) {
      return '<div class="agents">' + agentsHead('') + '<p class="agents-error" role="alert">' +
        esc(pipe.errors.agents) + '</p>' + Studio.ui.button({ text: 'Retry',
          data: { name: 'act', value: 'agents-retry' } }) + '</div>';
    }
    var shown = agentFilter(data.agents, agentsView.filter);
    var body = '<div class="agent-grid">' + shown.map(agentCard).join('') + '</div>';
    if (!shown.length) body = '<p class="agents-empty">No agents here right now.</p>';
    return '<div class="agents">' + agentsHead(filterPills(data.agents)) + body + footNote(data.notRecorded) +
      '</div>';
  }

  function agentOf(el) {
    var card = el.closest('[data-agent]');
    return { run: card.getAttribute('data-run'), task: card.getAttribute('data-task-id'),
      role: card.getAttribute('data-role') };
  }

  Studio.registerPage('agents', {
    deps: ['agents'],
    render: function () { return renderAgents(); },
    onShow: function () { fetchPipeline(['agents']); },
    actions: {
      'agents-filter': function (el) {
        agentsView.filter = el.getAttribute('data-pill');
        Studio.repaint('agents');
      },
      'agents-transcript': function (el) {
        var a = agentOf(el);
        Studio.openTranscript(a.run, a.task);
      },
      'agents-model': function (el) {
        Studio.state.modelsRole = agentOf(el).role;
        Studio.go('models');
      },
      'agents-bench': function () { Studio.go('benchmarks'); },
      'agents-retry': function () { return fetchPipeline(['agents']); }
    }
  });
`;
