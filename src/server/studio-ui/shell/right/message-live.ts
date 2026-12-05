// Live data for "Message an agent": live agents, their inbox and the run's own say lines.
export const messageLiveScript = String.raw`  // ─── Right panel: message an agent (live) ───────────────────────────────────
  var ml = { selected: null, byAgent: {}, labels: {}, draft: '', error: undefined };

  function mlStart(a) {
    var lanes = (pipe.activity && pipe.activity.lanes) || [];
    var lane = lanes.filter(function (l) { return l.id === a.key; })[0];
    return lane && lane.startedAt ? new Date(lane.startedAt).toISOString().slice(11, 16) : '';
  }

  // The main session is the project manager; two of them are told apart by start time.
  function mlLabel(a, all) {
    if (a.taskId) return a.role + ' · ' + String(a.taskId).replace(/^task-/, '');
    if (a.role !== 'pm' && a.role !== 'main') return a.role;
    var sessions = (all || []).filter(function (x) { return x.role === 'pm' || x.role === 'main'; });
    var start = sessions.length > 1 ? mlStart(a) : '';
    return names.role('pm') + (start ? ' · ' + start : '');
  }

  // Only live agents can be messaged.
  function mlAgents() {
    var list = (pipe.agents && pipe.agents.agents) || [];
    return list.filter(function (a) { return a.state !== 'idle'; });
  }

  function mlReplies(events, messages) {
    var first = messages.filter(function (m) { return m.from === 'owner'; })[0];
    if (!first) return [];
    return events.filter(function (e) { return e.kind === 'say' && !e.thinking && e.at > first.at; })
      .map(function (e) { return { id: 'say-' + e.seq, at: e.at, from: 'agent', text: e.text }; });
  }

  function mlTranscript(agent) {
    if (!agent.runId) return Promise.resolve([]);
    return api('/api/pipeline/transcripts/lane?kinds=say&id=' + encodeURIComponent(agent.runId))
      .then(function (b) { return b.events || []; }, function (e) {
        if (e.status === 404) return [];
        throw e;
      });
  }

  function mlLoad(agent) {
    var slot = ml.byAgent[agent.key] = ml.byAgent[agent.key] || { messages: [], step: 0, replies: [] };
    slot.loading = true;
    slot.seenStep = agent.step;
    var inbox = api('/api/pipeline/inbox?agent=' + encodeURIComponent(agent.key));
    return Promise.all([inbox, mlTranscript(agent)]).then(function (r) {
      slot.messages = r[0].messages || [];
      slot.step = r[0].agentStep || 0;
      slot.replies = mlReplies(r[1], slot.messages);
      ml.error = undefined;
    }, function (e) {
      ml.error = 'Could not load messages: ' + e.message;
    }).then(function () {
      slot.loading = false;
      slot.loaded = true;
      if (Studio.right.repaint) Studio.right.repaint();
    });
  }

  function mlSelected(agents) {
    var found = agents.filter(function (a) { return a.key === ml.selected; })[0];
    return found || agents[0] || null;
  }

  function mlEnsure(agent) {
    var slot = ml.byAgent[agent.key];
    if (slot && (slot.loading || (slot.loaded && slot.seenStep === agent.step))) return slot;
    mlLoad(agent);
    return ml.byAgent[agent.key];
  }

  // Props for Studio.right.messageAgent; starts a load when this agent has not been read yet.
  Studio.right.messageProps = function () {
    var agents = mlAgents();
    var agent = mlSelected(agents);
    var base = { agents: [], selected: null, messages: [], agentStep: 0, hasKey: Studio.hasKey() };
    var chips = agents.map(function (a) { return { key: a.key, label: mlLabel(a, agents) }; });
    chips.forEach(function (c) { ml.labels[c.key] = c.label; });
    var live = agents.filter(function (a) { return a.key === ml.selected; })[0];
    var gone = ml.selected && !live && ml.byAgent[ml.selected];
    if (gone) {
      var old = ml.byAgent[ml.selected];
      return { agents: chips, selected: ml.selected, endedLabel: ml.labels[ml.selected] || ml.selected,
        ended: true, hasKey: Studio.hasKey(), draft: '', messages: old.messages.concat(old.replies),
        agentStep: old.step };
    }
    if (!agent) return base;
    var slot = mlEnsure(agent);
    return { agents: chips, selected: agent.key, hasKey: Studio.hasKey(), draft: ml.draft, error: ml.error,
      messages: slot.messages.concat(slot.replies), agentStep: slot.step };
  };

  function mlPost(key, text) {
    return postJson('/api/pipeline/inbox', { agent: key, text: text }).then(function (r) { return r.message; });
  }

  function mlSend(text) {
    var props = Studio.right.messageProps();
    if (props.ended) return null;
    var slot = ml.byAgent[props.selected];
    var own = slot.messages;
    var render = function (p) {
      ml.error = p.error;
      slot.messages = p.messages.filter(function (m) { return m.from !== 'agent'; });
      if (Studio.right.repaint) Studio.right.repaint();
    };
    props.messages = own;
    ml.draft = '';
    return Studio.right.sendWithRollback(props, text, mlPost, render).then(function (done) {
      if (done.error) ml.draft = text;
      var live = mlAgents().filter(function (a) { return a.key === props.selected; })[0];
      return live ? mlLoad(live) : null;
    });
  }

  Studio.right.messageEvents = {
    pick: function (key) { ml.selected = key; ml.error = undefined; },
    draft: function (text) { ml.draft = text; },
    send: function (text) {
      if (text.trim()) mlSend(text.trim());
    }
  };

`;
