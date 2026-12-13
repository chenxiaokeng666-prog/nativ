// Pure client model: joins plan, telemetry, runs and escalations into one object per refresh.
export const modelScript = String.raw`  // ─── Studio client model: buildModel(api) is pure ──────────────────────────
  var RUN_ACTIVE = { spawning_worktree: 1, running: 1, verifying: 1, merging: 1 };
  function isRunActive(run) { return !!run && !!RUN_ACTIVE[run.status]; }
  var STALE_MS = 4 * 3600 * 1000;

  /** Text before the first colon, at most 46 characters. */
  function shortName(name) {
    var head = String(name || '').split(':')[0].replace(/^\s+|\s+$/g, '');
    if (head.length <= 46) return head;
    return head.slice(0, 44).replace(/[\s,&]+\S*$/, '') + '…';
  }

  function toTime(value) {
    var t = value ? Date.parse(value) : NaN;
    return isNaN(t) ? null : t;
  }

  function positive(n) { return typeof n === 'number' && isFinite(n) && n > 0 ? n : null; }

  /** Last non-empty line of a log tail, without colour codes. */
  function lastLine(text) {
    var lines = String(text || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/);
    for (var i = lines.length - 1; i >= 0; i--) {
      var line = lines[i].replace(/^\s+|\s+$/g, '');
      if (line) return line.length > 240 ? line.slice(0, 240) + '…' : line;
    }
    return null;
  }

  function attemptsOf(task, running) {
    var cb = task.circuitBreaker || {};
    var attempt = (cb.consecutiveFailures || 0) + (running ? 1 : 0);
    if (!attempt && task.status === 'blocked') {
      var m = /(\d+)\s+(?:fix\s+)?attempts?/i.exec(task.notes || '');
      attempt = m ? Number(m[1]) : 0;
    }
    return attempt || null;
  }

  function buildTask(t, milestoneId, index) {
    var b = index.breakdown[t.id] || null;
    var run = index.run[t.id] || null;
    var esc1 = index.escalation[t.id] || null;
    var running = t.status === 'in_progress';
    var startT = b ? toTime(b.startedAt) : null;
    if (startT == null && run && isRunActive(run)) startT = toTime(run.startedAt);
    var cost = b && b.actual ? positive(b.actual.costUsd) : null;
    if (cost == null && b && b.estimated) cost = positive(b.estimated.costUsd);
    var claimT = toTime(t.claimedAt);
    var stale = running && claimT != null && Studio.now() - claimT > STALE_MS && !isRunActive(run);
    return {
      id: t.id,
      title: t.title || t.id,
      description: t.description || '',
      status: stale ? 'pending' : t.status,
      claimedStatus: t.status,
      agent: t.assignedSubagent || null,
      recommendedModel: t.recommendedModel || null,
      deps: t.dependencies || [],
      files: t.targetFiles || [],
      verify: t.verificationCommand || '',
      milestoneId: milestoneId,
      children: [],
      waitingOn: [],
      isAvailable: !!t.isAvailable,
      reason: t.status === 'blocked' && t.notes ? String(t.notes).replace(/^\s+|\s+$/g, '') || null : null,
      attempt: attemptsOf(t, running),
      maxAttempts: (t.circuitBreaker && t.circuitBreaker.maxThreshold) || 3,
      claimT: claimT,
      stale: stale,
      startT: startT,
      endT: t.status === 'completed' && b ? toTime(b.completedAt) : null,
      durationMs: b ? positive(b.durationMs) : null,
      checkMs: b && b.verification ? positive(b.verification.durationMs) : null,
      costUsd: cost,
      run: run,
      latestLog: lastLine(index.logTail[t.id]),
      escalation: esc1,
      hasProposal: !!(esc1 && esc1.proposedPatch),
      drop: t.drop || null
    };
  }

  function indexApi(api) {
    var index = { breakdown: {}, run: {}, escalation: {}, logTail: api.logTail || {} };
    ((api.telemetry && api.telemetry.taskBreakdowns) || []).forEach(function (b) {
      if (b && b.taskId) index.breakdown[b.taskId] = b;
    });
    (api.runs || []).forEach(function (r) {
      var have = r && index.run[r.taskId];
      if (r && r.taskId && (!have || (isRunActive(r) && !isRunActive(have)))) index.run[r.taskId] = r;
    });
    (api.escalations || []).forEach(function (e) {
      var pending = e && (!e.status || e.status === 'pending_review');
      if (pending && e.taskId && !index.escalation[e.taskId]) index.escalation[e.taskId] = e;
    });
    return index;
  }

  // Dropped tasks are replaced, so they do not count toward milestone totals.
  function countLive(tasks) {
    return tasks.filter(function (t) { return t.status !== 'dropped'; }).length;
  }

  function finishMilestone(m) {
    // An archived milestone keeps its task count, so overall progress does not drop.
    var kept = m.archived ? (m.archived.taskCount || 0) : 0;
    m.total = countLive(m.tasks) + kept;
    m.done = m.tasks.filter(function (t) { return t.status === 'completed'; }).length + kept;
    var ends = m.tasks.map(function (t) { return t.endT || 0; });
    m.lastEndT = Math.max.apply(null, [0].concat(ends)) || null;
    m.workMs = m.tasks.reduce(function (sum, t) { return sum + (t.durationMs || 0); }, 0);
    var costs = m.tasks.filter(function (t) { return t.costUsd != null; });
    m.costUsd = costs.length ? costs.reduce(function (sum, t) { return sum + t.costUsd; }, 0) : null;
  }

  function linkTasks(tasks, byId, archivedIds) {
    tasks.forEach(function (t) {
      t.deps.forEach(function (d) {
        if (archivedIds[d]) return;
        var parent = byId[d];
        if (parent && parent.children.indexOf(t.id) === -1) parent.children.push(t.id);
        if (!parent || parent.status !== 'completed') t.waitingOn.push(d);
      });
    });
  }

  function needsYouItems(tasks, byId, api, styleDecisions) {
    var escalations = api.escalations, planChanges = api.planChanges;
    var seen = {}, items = [];
    var add = function (t) {
      seen[t.id] = true;
      items.push({ taskId: t.id, task: t, escalation: t.escalation, hasProposal: t.hasProposal,
        kind: t.status === 'blocked' ? 'stuck' : 'question' });
    };
    tasks.forEach(function (t) {
      if (t.status !== 'blocked' || t.attempt < t.maxAttempts) return;
      add(t);
      items[items.length - 1].kind = 'release';
    });
    (escalations || []).forEach(function (e) {
      var pending = e && (!e.status || e.status === 'pending_review');
      var t = pending && byId[e.taskId];
      // A completed task answered its own question; a left-over pending record is not a request for you.
      if (t && t.status !== 'completed' && t.status !== 'dropped' && !seen[e.taskId]) add(t);
    });
    (planChanges || []).forEach(function (c) {
      // Only held proposals are the owner's; the rest wait for the agent review.
      if (!(c && c.status === 'proposed' && c.review && c.review.held)) return;
      items.push({ kind: 'plan', key: 'plan:' + c.id, change: c });
    });
    (api.lessons || []).forEach(function (l) {
      if (l && l.status === 'proposed' && l.review && l.review.held) {
        items.push({ kind: 'lesson', key: 'lesson:' + l.id, lesson: l });
      }
    });
    styleDecisions.forEach(function (d) {
      items.push({ kind: 'style', key: 'style:' + d.rule, rule: d.rule, title: d.title,
        count: d.count, command: d.command });
    });
    return items;
  }

  function summaryOf(api, milestones, tasks) {
    var act = api.telemetry && api.telemetry.summary && api.telemetry.summary.actual;
    var st = api.status && api.status.telemetry;
    var pick = function (a, b) { return a != null && isFinite(a) ? a : (b != null && isFinite(b) ? b : null); };
    var contracts = api.status && api.status.contracts;
    var kept = milestones.reduce(function (n, m) { return n + (m.archived ? m.archived.taskCount || 0 : 0); }, 0);
    var done = tasks.filter(function (t) { return t.status === 'completed'; }).length + kept;
    var total = countLive(tasks) + kept;
    return {
      spendUsd: pick(act && act.spendUsd, st && st.actualSpendUsd),
      cacheHitRate: pick(act && act.cacheHitRate, st && st.cacheHitRate),
      cacheSavingsUsd: pick(act && act.cacheSavingsUsd, null),
      contractsPresent: contracts ? Object.keys(contracts).filter(function (k) { return contracts[k]; }).length : null,
      contractsTotal: 5,
      milestonesTotal: milestones.length,
      milestonesDone: milestones.filter(function (m) { return m.total > 0 && m.done === m.total; }).length,
      tasksTotal: total,
      tasksDone: done,
      tasksLeft: total - done
    };
  }

  function isOpenTask(t) { return t.status !== 'completed' && t.status !== 'dropped'; }

  /** The status id wins; else the first milestone with an open task; else the last one. */
  function pickActive(milestones, status) {
    var wanted = status && status.activeMilestoneId;
    var named = milestones.filter(function (m) { return m.id === wanted; })[0];
    if (named) return named.id;
    var open = milestones.filter(function (m) { return m.tasks.some(isOpenTask); })[0];
    if (open) return open.id;
    return milestones.length ? milestones[milestones.length - 1].id : null;
  }

  /** api = { milestones, status, telemetry, runs, escalations, planChanges, logTail },
   *  the raw slices from the server. */
  function buildModel(api) {
    api = api || {};
    var index = indexApi(api);
    var tasks = [], byId = {}, archivedIds = {};
    var milestones = (api.milestones || []).map(function (m, i) {
      var list = (m.tasks || []).map(function (t) {
        var task = buildTask(t, m.id, index);
        byId[task.id] = task;
        tasks.push(task);
        return task;
      });
      var archived = m.archived || null;
      if (archived) (archived.taskIds || []).forEach(function (id) { archivedIds[id] = true; });
      return { id: m.id, name: m.name || m.id, short: shortName(m.name || m.id), status: m.status, idx: i,
        tasks: list, archived: archived };
    });
    linkTasks(tasks, byId, archivedIds);
    milestones.forEach(finishMilestone);
    var active = pickActive(milestones, api.status);
    // Until the pipeline status has loaded there are no style decisions to list
    var styleDecisions = api.status ? api.status.styleDecisions : [];
    return {
      milestones: milestones,
      tasks: tasks,
      byId: byId,
      activeMilestoneId: active,
      running: tasks.filter(function (t) { return t.status === 'in_progress' && !t.stale; }),
      stuck: tasks.filter(function (t) { return t.status === 'blocked'; }),
      needsYou: needsYouItems(tasks, byId, api, styleDecisions),
      summary: summaryOf(api, milestones, tasks),
      reviewUnread: api.digest && api.digest.unread ? api.digest.unread : 0
    };
  }

  /** Stores the model. The selection follows the active milestone unless the owner picked another. */
  Studio.setModel = function (model) {
    var S = Studio.state;
    var known = model.milestones.some(function (m) { return m.id === S.milestoneId; });
    var followed = !S.milestoneId || S.milestoneId === S.autoMilestoneId;
    Studio.model = model;
    if (!known || followed) S.milestoneId = model.activeMilestoneId;
    S.autoMilestoneId = model.activeMilestoneId;
  };
  // The only place that answers which milestone is active (the router once defined its own).
  Object.defineProperty(Studio, 'activeMilestone', {
    configurable: true,
    get: function () {
      return function (model) {
        var m = model || Studio.model;
        var list = (m && m.milestones) || [];
        return list.filter(function (x) { return x.id === m.activeMilestoneId; })[0] || null;
      };
    },
    set: function () { /* an older definition must not replace this one */ }
  });
  Studio.buildModel = buildModel;

`;
