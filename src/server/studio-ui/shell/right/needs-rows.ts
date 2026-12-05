// Pure right-panel chunk: Studio.right.decisionCard and Studio.right.needsSection (decisions held for you).
export const needsRowsScript = String.raw`  // ─── Right panel: decision cards (pure) ─────────────────────────────────────
  Studio.right = Studio.right || {};

  var DEC_LONG = 110;
  var DEC_CLAMP = 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden';
  var DEC_WORD = { approve: 'Approve', reject: 'Reject' };
  var DEC_BUSY = { approve: 'Approving...', reject: 'Rejecting...' };
  var DEC_ASK_LESSON = { ask: 'home-lesson-ask-', confirm: 'home-lesson-confirm', cancel: 'home-lesson-cancel' };
  var DEC_ASK_PLAN = { ask: 'home-plan-ask-', confirm: 'home-plan-confirm', cancel: 'home-plan-cancel' };

  function decPipe() { return typeof pipe !== 'undefined' ? pipe : { planUi: {} }; }

  function decUi(key, more) {
    var ui = decPipe().planUi;
    if (!ui[key]) ui[key] = more ? { confirm: null, busy: null, more: false } : { confirm: null, busy: null };
    return ui[key];
  }

  function decWhy(text) { return '<span class="why">' + esc(text) + '</span>'; }
  function decBy(who) { return who ? '<span class="why dim">' + esc('Proposed by ' + who) + '</span>' : ''; }

  function decBtn(act, id, label, cls, disabled) {
    return '<button type="button" class="btn ' + (cls || 'outline') + '" data-act="' + act + '" data-id="' +
      esc(id) + '"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
  }

  // Without a key the owner opens the Studio from a terminal, where deciding works.
  function decNoKey() {
    var cmd = 'nativ studio';
    return '<code class="mono cmd">' + esc(cmd) + '</code>' +
      '<span class="copy-wrap"><span class="tooltip">Copied!</span>' +
      '<button type="button" class="btn outline" data-act="home-copy-style" data-cmd="' + esc(cmd) +
      '">Copy</button></span>' + decWhy('Open Studio from your terminal to decide here.');
  }

  function decMore(text, ui, act, id) {
    var clamp = ui.more ? '' : ' style="' + DEC_CLAMP + '"';
    var long = String(text || '').length > DEC_LONG;
    return '<span class="why"' + clamp + '>' + esc(text) + '</span>' + (long ?
      '<button type="button" class="btn link" data-act="' + act + '" data-id="' + esc(id) + '">' +
      (ui.more ? 'Show less' : 'Show more') + '</button>' : '');
  }

  // Approve and Reject with inline confirm; shared by plan change and lesson cards.
  function decKeyed(c, ui, act) {
    var failed = !!(c.check && c.check.ok === false);
    if (ui.busy) {
      var a = ui.busy === 'approve' ? DEC_BUSY.approve : 'Approve';
      var r = ui.busy === 'reject' ? DEC_BUSY.reject : 'Reject';
      return decBtn(act.ask + 'approve', c.id, a, 'primary', true) + decBtn(act.ask + 'reject', c.id, r, '', true);
    }
    if (ui.confirm) {
      return decWhy(DEC_WORD[ui.confirm] + ' ' + c.id + '?') +
        decBtn(act.confirm, c.id, 'Confirm', 'primary') + decBtn(act.cancel, c.id, 'Cancel', '');
    }
    return decBtn(act.ask + 'approve', c.id, 'Approve', 'primary', failed) +
      decBtn(act.ask + 'reject', c.id, 'Reject', '');
  }

  function decPlanWords(c) {
    var b = c.change || {};
    var id = c.taskId;
    if (b.drop) return 'Drop ' + id + (b.drop.replacedBy ? ', replaced by ' + b.drop.replacedBy : '');
    var parts = [];
    if ((b.addDependencies || []).length) parts.push('add ' + b.addDependencies.join(', '));
    if ((b.removeDependencies || []).length) parts.push('remove ' + b.removeDependencies.join(', '));
    if (b.release && !parts.length && b.notes == null) return 'Release ' + id;
    if (b.release) parts.push('release');
    if (b.notes != null) parts.push('new notes');
    return id + ': ' + parts.join(', ');
  }

  function decPlanEffects(c) {
    var list = (c.effects && c.effects.rewired) || [];
    return list.map(function (r) { return decWhy(r.taskId + ' will wait on ' + r.to + ' instead of ' + r.from); }).join('');
  }

  function decPlan(item, hasKey) {
    var c = item.change;
    var ui = decUi(c.id, true);
    var bad = c.check && c.check.ok === false;
    var fail = bad ? '<span class="why bad">' + esc(c.check.reason || 'This change no longer applies.') + '</span>' : '';
    return { kind: 'Plan change', id: c.id,
      body: decWhy(decPlanWords(c)) + decMore(c.reason, ui, 'home-plan-more', c.id) + decBy(c.proposedBy) +
        decPlanEffects(c) + fail,
      acts: hasKey ? decKeyed(c, ui, DEC_ASK_PLAN) : decNoKey() };
  }

  function decLessonScope(l) {
    var parts = [];
    if (l.role) parts.push('for role ' + l.role);
    if ((l.files || []).length) parts.push('files ' + l.files.join(', '));
    return parts.join('; ');
  }

  function decLesson(item, hasKey) {
    var l = item.lesson;
    var ui = decUi('lesson:' + l.id, true);
    var scope = decLessonScope(l);
    return { kind: 'Lesson', id: l.id,
      body: decMore(l.insight, ui, 'home-lesson-more', l.id) + (scope ? decWhy(scope) : '') + decBy(l.proposedBy),
      acts: hasKey ? decKeyed(l, ui, DEC_ASK_LESSON) : decNoKey() };
  }

  function decCopyCommand(command) { return String(command).replace(/nativ\|codebase$/, ''); }

  function decStyleActs(item, hasKey) {
    var id = esc(item.rule);
    if (!hasKey) {
      return '<span class="copy-wrap"><span class="tooltip">Copied!</span>' +
        '<button type="button" class="btn outline" data-act="home-copy-style" data-cmd="' +
        esc(decCopyCommand(item.command)) + '">Copy</button></span>';
    }
    return '<button type="button" class="btn primary" data-act="home-style-nativ" data-id="' + id +
      '">Follow nativ</button><button type="button" class="btn outline" data-act="home-style-codebase" data-id="' +
      id + '">Follow codebase</button>';
  }

  function decStyle(item, hasKey) {
    var files = item.count === 1 ? 'file' : 'files';
    return { kind: 'Code style decision', id: item.rule,
      body: decWhy('Code style: ' + item.title + ', ' + item.count + ' ' + files) +
        '<code class="mono cmd">' + esc(item.command) + '</code>',
      acts: decStyleActs(item, hasKey) };
  }

  function decReason(item) {
    var t = item.task;
    if (t.status === 'blocked') return t.reason || 'Paused after 3 attempts.';
    var e = item.escalation || {};
    return e.reason || e.summary || e.details || 'Needs your decision.';
  }

  function decReleaseActs(t, hasKey) {
    if (!hasKey) return decNoKey();
    var ui = decUi('release:' + t.id, false);
    if (ui.busy) return decBtn('home-release-ask', t.id, 'Releasing...', 'primary', true);
    if (ui.confirm) {
      return decWhy('Release ' + t.id + '? It gets three new attempts.') +
        decBtn('home-release-confirm', t.id, 'Release', 'primary') + decBtn('home-release-cancel', t.id, 'Leave it', '');
    }
    return decBtn('home-release-ask', t.id, 'Release', 'primary') + decBtn('home-release-cancel', t.id, 'Leave it', '');
  }

  function decTaskActs(item) {
    var t = item.task;
    var busy = Studio.busyAction ? Studio.busyAction(t.id) : null;
    var stuck = t.status === 'blocked';
    var out = '<button type="button" class="btn outline" data-task="' + esc(t.id) + '">' +
      (stuck ? 'See what failed' : 'Open task') + '</button>';
    var spin = function (act, label, cls) {
      return '<button type="button" class="btn ' + cls + '" data-act="' + act + '" data-id="' + esc(t.id) + '"' +
        (busy ? ' disabled' : '') + '>' + (busy === act.slice(5) ? '<span class="spinner" aria-hidden="true"></span>' : '') +
        esc(label) + '</button>';
    };
    if (stuck) out += spin('home-start', 'Try again', 'outline');
    if (item.hasProposal) out += spin('home-proposal', 'Review proposal', 'primary');
    else if (item.escalation) out += spin('home-ask', 'Ask the architect', 'primary');
    return out;
  }

  function decTask(item, hasKey) {
    var t = item.task;
    if (item.kind === 'release' && t.attempt >= t.maxAttempts) {
      return { kind: 'Blocked after 3 failed checks', id: t.id,
        body: decWhy(t.title) + decWhy(decReason(item)), acts: decReleaseActs(t, hasKey) };
    }
    return { kind: 'Human Decision Required', id: t.id, body: decWhy(decReason(item)), acts: decTaskActs(item) };
  }

  function decParts(item, hasKey) {
    if (item.kind === 'style') return decStyle(item, hasKey);
    if (item.kind === 'plan') return decPlan(item, hasKey);
    if (item.kind === 'lesson') return decLesson(item, hasKey);
    return decTask(item, hasKey);
  }

  /** One card for a model.needsYou item, with the same buttons the Home list had. */
  Studio.right.decisionCard = function (item, hasKey) {
    var p = decParts(item, hasKey);
    var key = item.key || (item.task && item.task.id) || item.rule;
    return '<article class="needs-card decision" data-need="' + esc(key) + '" data-kind="' + esc(item.kind) + '">' +
      '<div class="card-kind warn">' + esc(p.kind) + ' <span class="mono">' + esc(p.id) + '</span></div>' +
      '<div class="dec-body">' + p.body + '</div><div class="card-actions">' + p.acts + '</div></article>';
  };

  /** Proposals no agent has reviewed yet, folded away; the owner may still decide them first. */
  Studio.right.waitingSection = function (items, hasKey) {
    if (!items.length) return '';
    var rows = items.map(function (i) { return Studio.right.decisionCard(i, hasKey); }).join('');
    return '<details class="waiting needs-you" data-sec="waiting"><summary>Waiting for agent review (' + items.length +
      ')</summary>' + rows + '</details>';
  };

  /** props as Studio.right.needsYou plus decisions: model.needsYou items. Counts both kinds in one pill. */
  Studio.right.needsSection = function (props) {
    var items = props.decisions || [];
    if (!items.length || props.status) return Studio.right.needsYou(props);
    var open = props.cards.filter(function (c) { return !c.resolvedAt; });
    var count = open.length + items.length + props.rows.length;
    var head = '<h3>Needs you <span class="pill bad" data-fact="needs-you">' + count + '</span></h3>';
    var cards = open.map(function (c) { return needsCardHtml(c, props.hasKey, props.pending); }).join('');
    var dec = items.map(function (i) { return Studio.right.decisionCard(i, props.hasKey); }).join('');
    return '<section class="needs-you">' + head + cards + dec + props.rows.map(needsRowHtml).join('') + '</section>';
  };

`;
