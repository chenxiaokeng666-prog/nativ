// Agents page: one card per live run or idle role, from GET /api/pipeline/agents.
export const agentsScript = String.raw`  var esc = Studio.ui.esc;
  var agentsView = { data: null, error: '', filter: 'all' };
  var STATE_WORD = { working: 'Working', checking: 'Checking', waiting: 'Waiting on you',
    paused: 'Paused', idle: 'Idle' };
  var STATE_TONE = { working: 'run', checking: 'run', waiting: 'warn', paused: 'warn', idle: 'neutral' };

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

  function chipBtn(key, label, count) {
    return '<button type="button" class="chip" data-act="agents-filter" data-key="' + key +
      '" aria-pressed="' + (agentsView.filter === key) + '">' + esc(label + ' ' + count) + '</button>';
  }

  function cardName(a) {
    var role = a.role.charAt(0).toUpperCase() + a.role.slice(1);
    return a.taskId ? role + ' · ' + a.taskId : role;
  }

  function stateText(a) {
    var word = STATE_WORD[a.state] || a.state;
    return a.step ? word + ' · step ' + a.step : word;
  }

  function statsRow(s) {
    var rate = s.firstTryRate === null ? 'no first-try rate' : Math.round(s.firstTryRate * 100) + '% first try';
    var cost = s.costUsd === null ? '' : '<span>' + esc(Studio.tiles.formatPrice(s.costUsd)) + '</span>';
    return '<div class="stats"><span>' + s.tasks + ' tasks</span><span>' + rate + '</span>' + cost + '</div>';
  }

  function cardActions(a) {
    var transcript = '';
    if (a.taskId) {
      transcript = '<button type="button" class="btn small" data-act="agents-transcript" data-id="' +
        esc(a.taskId) + '" data-run="' + esc(a.key) + '">Transcript</button>';
    }
    return '<div class="acts">' + transcript + '<button type="button" class="btn small" ' +
      'data-act="agents-model" data-key="' + esc(a.role) + '">Change model</button></div>';
  }

  function agentCard(a) {
    var chip = Studio.tiles.agentRow({ name: cardName(a), provider: a.provider,
      model: a.model || 'model not set', effort: a.effort ? 'effort ' + a.effort : '' });
    return '<article class="agent-card" data-agent="' + esc(a.key) + '"><div class="who">' +
      '<span class="avatar" aria-hidden="true">' + esc(a.role.charAt(0).toUpperCase()) + '</span>' +
      esc(cardName(a)) + '</div><span class="state" data-tone="' + (STATE_TONE[a.state] || 'neutral') +
      '">' + esc(stateText(a)) + '</span><div class="doing">' + esc(a.doing) + '</div>' + chip +
      statsRow(a.stats) + cardActions(a) + '</article>';
  }

  function footNote(n) {
    if (!n) return '';
    return '<p class="foot-note">' + n + ' older tasks show as "Not recorded". They finished before nativ ' +
      'began logging who did the work, so no agent is credited. Tasks that have not started do not ' +
      'appear here at all. <button type="button" class="link" data-act="agents-bench">' +
      'See in Benchmarks</button></p>';
  }

  function agentsHead() {
    return '<div class="page-head"><h1>Agents</h1><p>Every agent has a role, a provider and a model. ' +
      'Nothing runs as "unknown".</p></div>';
  }

  function renderAgents() {
    var d = agentsView.data;
    if (agentsView.error && !d) {
      return '<div class="agents">' + agentsHead() + '<p class="bad" role="alert">' + esc(agentsView.error) +
        '</p><button type="button" class="btn" data-act="agents-retry">Retry</button></div>';
    }
    if (!d) return '<div class="agents">' + agentsHead() + '<div class="skeleton"></div></div>';
    var c = agentCounts(d.agents);
    var chips = '<div class="chips">' + chipBtn('all', 'All', c.all) + chipBtn('working', 'Working', c.working) +
      chipBtn('idle', 'Idle', c.idle) + '</div>';
    var cards = agentFilter(d.agents, agentsView.filter).map(agentCard).join('');
    return '<div class="agents">' + agentsHead() + chips + '<div class="agent-grid">' + cards + '</div>' +
      footNote(d.notRecorded) + '</div>';
  }

  function loadAgents() {
    return api('/api/pipeline/agents').then(function (body) {
      agentsView.data = body;
      agentsView.error = '';
    }, function (e) {
      agentsView.error = e.message || 'Request failed';
    }).then(function () { Studio.repaint('agents'); });
  }

  function setFilter(el) {
    agentsView.filter = el.getAttribute('data-key');
    Studio.repaint('agents');
  }

  Studio.registerPage('agents', {
    deps: ['status', 'tasks'],
    render: function () { return renderAgents(); },
    onShow: function () { loadAgents(); },
    actions: {
      'agents-filter': setFilter,
      'agents-transcript': function (el) {
        Studio.openTranscript(el.getAttribute('data-run'), el.getAttribute('data-id'));
      },
      'agents-model': function () { toast('Change a role model in your nativ settings.', 'ok'); },
      'agents-bench': function () { Studio.go('benchmarks'); },
      'agents-retry': function () { return loadAgents(); }
    }
  });
`;
