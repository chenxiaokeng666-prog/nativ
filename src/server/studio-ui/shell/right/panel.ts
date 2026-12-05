// Right panel: the pure html builder (Studio.right.panel) and the mount with its own click handling.
export const panelPureScript = String.raw`  // ─── Right panel: cards from live data (pure) ───────────────────────────────
  Studio.right = Studio.right || {};

  // The first connected provider of another family, or null when there is none.
  function panelMoveTarget(card, providers) {
    var home = names.provider(card.provider);
    var found = null;
    (providers || []).forEach(function (p) {
      if (found || p.state !== 'connected') return;
      if (names.provider(p.family || p.id) !== home) found = p;
    });
    return found;
  }

  function panelMoveLabel(card, target) {
    var n = (card.roles || []).length || 1;
    var who = n === 2 ? 'both' : String(n);
    return 'Move ' + who + ' to ' + names.provider(target.id);
  }

  function panelAction(card, a, providers) {
    if (a.id !== 'move_provider') return a;
    var target = panelMoveTarget(card, providers);
    if (!target) return null;
    return { id: a.id, label: panelMoveLabel(card, target), recommended: a.recommended, provider: target.id };
  }

  function panelCard(card, providers) {
    var copy = {};
    Object.keys(card).forEach(function (k) { copy[k] = card[k]; });
    copy.provider = card.provider ? names.provider(card.provider) : '';
    copy.actions = card.actions.map(function (a) { return panelAction(card, a, providers); })
      .filter(Boolean);
    return copy;
  }

  function panelNeedsStatus(env) {
    if (env.errors && env.errors.attention && !env.loaded.attention) return 'error';
    return env.loaded.attention ? '' : 'loading';
  }

  function panelReviewProps(env) {
    var low = env.queue.low;
    var one = env.queue.one;
    var count = function (list, key, value) {
      return list.filter(function (i) { return i[key] === value; }).length;
    };
    return {
      lessons: count(low, 'kind', 'lesson'),
      planChanges: count(low, 'kind', 'plan_change') + count(one, 'tag', 'Plan change'),
      escalations: count(one, 'tag', 'Escalation'),
      held: one.length, batch: env.queue.batch, hasKey: env.hasKey, now: env.now
    };
  }

  // Proposed plan changes and lessons that no agent has reviewed yet.
  function panelWaiting(env) {
    var out = [];
    var waits = function (x) { return x.status === 'proposed' && !(x.review && x.review.held); };
    (env.planChanges || []).filter(waits).forEach(function (c) {
      out.push({ kind: 'plan', key: 'plan:' + c.id, change: c });
    });
    (env.lessons || []).filter(waits).forEach(function (l) {
      out.push({ kind: 'lesson', key: 'lesson:' + l.id, lesson: l });
    });
    return out;
  }

  /** env = { attention, decisions, providers, queue: { low, one, batch }, hasKey, now, pending, loaded, errors }. */
  Studio.right.panel = function (env) {
    var needs = Studio.right.needsSection({
      cards: env.attention.map(function (c) { return panelCard(c, env.providers); }),
      decisions: env.decisions || [], rows: [], hasKey: env.hasKey, pending: env.pending,
      status: panelNeedsStatus(env), error: env.errors && env.errors.attention
    });
    var waiting = Studio.right.waitingSection(panelWaiting(env), env.hasKey);
    return needs + waiting + Studio.right.reviewSummary(panelReviewProps(env));
  };

`;

export const panelMountScript = String.raw`  // ─── Right panel: mount, repaint and clicks ─────────────────────────────────
  var rpEl = $('bento-right-panel');
  var rpPending = {};
  var rpExpiry = null;

  function rpEnv() {
    var q = Studio.reviewQueue;
    return {
      attention: pipe.attention, decisions: Studio.model ? Studio.model.needsYou : [],
      planChanges: pipe.planChanges, lessons: pipe.lessons, providers: pipe.providers, hasKey: Studio.hasKey(), now: Date.now(),
      queue: { low: q.low, one: q.one, batch: q.batch }, pending: rpPending,
      loaded: pipe.loaded, errors: pipe.errors
    };
  }

  // The undo window closes by itself, so repaint when it does.
  function rpWatchExpiry() {
    clearTimeout(rpExpiry);
    var batch = Studio.reviewQueue.batch;
    if (!batch || !batch.id) return;
    var left = REVIEW_UNDO_MS - (Date.now() - Date.parse(batch.at));
    if (left > 0) rpExpiry = setTimeout(paintRightPanel, left + 50);
  }

  function paintRightPanel() {
    var html = Studio.right.panel(rpEnv());
    rpWatchExpiry();
    if (rpEl.__html === html) return;
    var memo = focusMemo(rpEl);
    var top = rpEl.scrollTop;
    rpEl.innerHTML = html;
    rpEl.__html = html;
    restoreFocus(rpEl, memo);
    rpEl.scrollTop = top;
  }

  function rpCardAction(btn) {
    var key = btn.getAttribute('data-card') + ':' + btn.getAttribute('data-action');
    if (rpPending[key]) return;
    rpPending[key] = true;
    paintRightPanel();
    var body = { cardId: btn.getAttribute('data-card'), action: btn.getAttribute('data-action') };
    if (btn.getAttribute('data-provider')) body.provider = btn.getAttribute('data-provider');
    postJson('/api/pipeline/attention/act', body).then(function (r) {
      toast(r.message || 'Done', 'ok');
    }, function (err) {
      toast(err.message);
    }).then(function () {
      delete rpPending[key];
      return Promise.resolve(fetchPipeline(['attention', 'agents']));
    }).then(paintRightPanel);
  }

  var RP_ACTS = {
    'rv-bulk': function () { Studio.reviewQueue.markAllGood(); },
    'rv-bulk-undo': function () { Studio.reviewQueue.undo(); },
    retry: function (el) { fetchPipeline([el.getAttribute('data-key')]); }
  };

  rpEl.addEventListener('click', function (e) {
    var task = e.target.closest('[data-task]');
    if (task) { openDetail(task.getAttribute('data-task')); return; }
    var act = e.target.closest('[data-act]');
    var handler = act && !act.disabled && (RP_ACTS[act.getAttribute('data-act')] ||
      Studio.right.actions[act.getAttribute('data-act')]);
    if (handler) { handler(act); return; }
    var card = e.target.closest('[data-card][data-action]');
    if (card && !card.disabled) rpCardAction(card);
  });

  Studio.right.repaint = paintRightPanel;
  Studio.onPaint(paintRightPanel);
  paintRightPanel();

`;
