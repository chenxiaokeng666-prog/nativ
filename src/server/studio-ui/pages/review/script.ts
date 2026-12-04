// Review page client script: the agent decision digest. Exports Studio.reviewRow for later pages.
export const reviewScript = String.raw`  var esc = Studio.ui.esc;
  var FILTER_KEY = 'nativ-studio:review-filter';
  var CHIPS = [['all', 'All'], ['review', 'To review'], ['undone', 'Undone']];
  var KINDS = { lesson: 'Lesson', plan_change: 'Plan change', style: 'Code style',
    escalation: 'Escalation', task_add: 'New task' };
  var DECISIONS = { approved: 'Approved', rejected: 'Rejected', applied: 'Applied' };
  var REASONS = { fits: 'fits the plan', duplicate: 'duplicate', 'contradicts-contract': 'contradicts the contract',
    'not-a-fact': 'not a fact', 'too-broad': 'too broad', 'contract-change': 'changes the contract',
    'unsafe-scope': 'unsafe scope', stale: 'stale', unrelated: 'unrelated', 'needs-owner': 'needs the owner',
    'split-evidence': 'split evidence', 'follow-nativ': 'follow nativ', 'follow-codebase': 'follow the codebase',
    attempts: 'three failed attempts', 'secret-text': 'secret text', 'unclear-answer': 'unclear answer',
    'reviewer-failed': 'reviewer failed', undone: 'undone' };
  var filter = 'review';
  var confirming = null;
  var busy = {};
  var over = {};
  var seenNow = {};
  var expanded = {};

  try {
    var saved = localStorage.getItem(FILTER_KEY);
    if (saved === 'all' || saved === 'review' || saved === 'undone') filter = saved;
  } catch (e) { /* storage blocked */ }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function clock(iso) {
    var d = new Date(iso);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function current(e) { return over[e.id] || e; }
  function isUndone(e) { return !!e.undo && e.undo.status === 'undone'; }
  function isUnread(e) { return !e.seenAt && !seenNow[e.id] && !isUndone(e); }

  function who(d) {
    if (!d) return '';
    if (d.kind === 'agent') return 'by ' + d.role + ' agent (' + d.model + ')';
    if (d.kind === 'rule') return 'by rule ' + d.rule;
    return 'by ' + (d.name || 'you');
  }

  function undoLine(u) {
    if (u.status === 'undone') {
      return 'Undone by ' + (u.undoneBy || 'owner') + (u.undoneAt ? ' at ' + clock(u.undoneAt) : '');
    }
    if (u.status === 'available') return '';
    return u.restores || (u.status === 'expired' ? 'Undo expired.' : 'Undo unavailable.');
  }

  function noteHtml(e) {
    if (!e.note) return '';
    var open = expanded[e.id];
    var more = e.note.length > 120 ? ' <button type="button" class="rv-link" data-act="rv-more" data-id="' +
      esc(e.id) + '">' + (open ? 'Show less' : 'Show more') + '</button>' : '';
    return '<div><span class="rv-note' + (open ? ' open' : '') + '">' + esc(e.note) + '</span>' + more + '</div>';
  }

  function line3(e) {
    var parts = [who(e.decider)];
    if (e.reason) parts.push(REASONS[e.reason] || e.reason);
    parts.push(undoLine(e.undo || {}));
    var text = parts.filter(Boolean).join(', ');
    return (text ? '<div class="rv-l3">' + esc(text) + '</div>' : '') + noteHtml(e);
  }

  function btn(act, label, e, extra) {
    return '<button type="button" class="rv-btn" data-act="' + act + '" data-id="' + esc(e.id) + '"' +
      (extra || '') + '>' + label + '</button>';
  }

  function keyless(e) {
    var cmd = 'nativ digest undo ' + e.id;
    return '<div class="rv-cmd"><span class="mono">' + esc(cmd) + '</span><span class="tip-wrap">' +
      '<button type="button" class="rv-btn" data-act="rv-copy" data-cmd="' + esc(cmd) + '">Copy</button>' +
      '<span class="tooltip">Copied</span></span></div>' +
      '<div class="rv-l3">Open Studio from your terminal to undo here.</div>';
  }

  function confirmHtml(e) {
    return '<span class="rv-ask">Undo ' + esc(e.id) + '? ' + esc((e.undo && e.undo.restores) || '') + '</span>' +
      btn('rv-confirm', 'Confirm', e) + btn('rv-cancel', 'Cancel', e);
  }

  function actions(e) {
    var st = e.undo ? e.undo.status : '';
    if (!pipe.session.human) return st === 'available' ? '<div class="rv-acts">' + keyless(e) + '</div>' : '';
    if (busy[e.id]) return '<div class="rv-acts">' + btn('rv-confirm', 'Undoing...', e, ' disabled') + '</div>';
    if (confirming === e.id) return '<div class="rv-acts">' + confirmHtml(e) + '</div>';
    var out = '';
    if (st === 'available') out += btn('rv-undo', 'Undo', e);
    if (isUnread(e)) out += btn('rv-seen', 'Looks right', e);
    return out ? '<div class="rv-acts">' + out + '</div>' : '';
  }

  function reviewRow(entry) {
    var e = current(entry);
    var ref = e.ref ? '<span class="mono">' + esc(e.ref) + '</span>' : '';
    return '<section class="rv-row" data-entry="' + esc(e.id) + '"><div class="rv-main"><div class="rv-l1">' +
      '<span class="mono rv-muted">' + clock(e.at) + '</span><b class="rv-kind">' + esc(KINDS[e.kind] || e.kind) +
      '</b>' + ref + '<span class="rv-dec">' + esc(DECISIONS[e.decision] || e.decision) + '</span></div>' +
      '<div class="rv-sum">' + esc(e.summary) + '</div>' + line3(e) + '</div>' + actions(e) + '</section>';
  }
  Studio.reviewRow = reviewRow;

  // ─── Bulk review: low-risk group, undo banner and the one-click group ───
  var LOW_KEYS = ['addDependencies', 'removeDependencies', 'notes'];
  var batch = null;
  var bulkBusy = false;

  function notHeld(x) { return x.status === 'proposed' && !(x.review && x.review.held); }
  function isLowChange(c) {
    var keys = Object.keys(c.change || {});
    return notHeld(c) && keys.length > 0 && keys.every(function (k) { return LOW_KEYS.indexOf(k) >= 0; });
  }

  function lowRisk() {
    var out = [];
    (pipe.lessons || []).filter(notHeld).forEach(function (l) {
      out.push({ id: l.id, kind: 'lesson', tag: 'Lesson', text: l.insight || l.text || l.id });
    });
    (pipe.planChanges || []).filter(isLowChange).forEach(function (c) {
      out.push({ id: c.id, kind: 'plan_change', tag: 'Plan change', text: c.reason || c.summary || c.id });
    });
    return out;
  }

  // Only plan changes that touch more than notes and dependencies, and escalations.
  function oneClick() {
    var out = [];
    (pipe.planChanges || []).filter(function (c) { return notHeld(c) && !isLowChange(c); }).forEach(function (c) {
      out.push({ id: c.id, tag: 'Plan change', text: c.reason || c.summary || c.id });
    });
    (pipe.escalations || []).forEach(function (e) {
      out.push({ id: e.id || e.taskId, tag: 'Escalation', text: e.details || e.type || 'Needs a decision' });
    });
    return out;
  }

  function lowRow(i) {
    return Studio.tiles.feedRow({ title: i.tag, detail: i.text, kind: i.kind });
  }

  function oneRow(i) {
    return '<div class="rv-one">' + Studio.tiles.feedRow({ title: i.tag, detail: i.text }) +
      '<button type="button" class="rv-btn" data-act="rv-details" data-id="' + esc(i.id) + '">Details</button>' +
      '<button type="button" class="rv-btn" data-act="rv-decide" data-id="' + esc(i.id) + '">Decide</button></div>';
  }

  function summaryHtml(low) {
    var lessons = low.filter(function (i) { return i.kind === 'lesson'; }).length;
    var html = Studio.right.reviewSummary({ lessons: lessons, planChanges: low.length - lessons,
      batch: batch, hasKey: !!pipe.session.human, now: Date.now() });
    if (bulkBusy) return '<div class="review-summary"><strong>Approving...</strong></div>';
    return html.replace('data-mark-all', 'data-act="rv-bulk"')
      .replace('data-undo=', 'data-act="rv-bulk-undo" data-undo=');
  }

  function bulkHtml() {
    if (typeof Studio.tiles === 'undefined' || !Studio.tiles.frame) return '';
    var low = lowRisk();
    var one = oneClick();
    var out = '';
    if (low.length || batch) {
      out += summaryHtml(low) + Studio.tiles.frame({ title: 'Low risk · ' + low.length,
        state: low.length ? 'ready' : 'empty', emptyText: 'Nothing low-risk is waiting.',
        body: '<p class="rv-note-line">Lessons and plan reorders. None of them change data or contracts.</p>' +
          low.map(lowRow).join('') });
    }
    if (one.length) {
      out += Studio.tiles.frame({ title: 'Needs one click each · ' + one.length,
        state: 'ready', body: '<p class="rv-note-line">Destructive changes, credentials and contract ' +
          'changes are never bulk-approved.</p>' + one.map(oneRow).join('') });
    }
    return out;
  }

  function bulkApprove() {
    bulkBusy = true;
    Studio.repaint('review');
    postJson('/api/pipeline/review/bulk', { ids: lowRisk().map(function (i) { return i.id; }) }).then(function (r) {
      bulkBusy = false;
      if (r.batchId) {
        var items = r.approved.map(function (id) { return { ref: id }; });
        batch = { id: r.batchId, at: new Date().toISOString(), items: items };
      }
      fetchPipeline(['lessons', 'planChanges', 'digest']);
      Studio.repaint('review');
    }, function (err) {
      bulkBusy = false;
      toast(err.message);
      Studio.repaint('review');
    });
  }

  function bulkUndo() {
    var id = batch.id;
    postJson('/api/pipeline/review/bulk/undo', { batchId: id }).then(function () {
      batch = null;
      toast('Undone', 'ok');
      fetchPipeline(['lessons', 'planChanges', 'digest']);
      Studio.repaint('review');
    }, function (err) {
      var gone = err.code === 'UNDO_EXPIRED' || err.code === 'UNDO_DONE' || err.code === 'BATCH_NOT_FOUND';
      if (gone) batch = null;
      toast(err.message);
      Studio.repaint('review');
    });
  }

  function entries() { return pipe.digest.entries.map(current); }

  function visible(list) {
    if (filter === 'review') return list.filter(isUnread);
    if (filter === 'undone') return list.filter(isUndone);
    return list;
  }

  function head(unread) {
    var chips = CHIPS.map(function (c) {
      var on = c[0] === filter;
      return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-act="rv-filter" data-f="' + c[0] +
        '" aria-pressed="' + on + '">' + c[1] + '</button>';
    }).join('');
    return '<div class="rv-head"><h1>Review</h1><span class="rv-count">' + unread + ' to review</span>' +
      '<div class="chips" role="group" aria-label="Filter">' + chips + '</div></div>';
  }

  function skeleton() {
    var row = '<div class="rv-row"><div class="rv-main"><div class="skel" style="width:40%"></div>' +
      '<div class="skel" style="width:90%"></div><div class="skel" style="width:50%"></div></div></div>';
    return head(0) + '<div class="rv-list">' + row + row + row + '</div>';
  }

  function render() {
    var err = pipe.errors.digest;
    if (err && !pipe.digest.entries.length) return head(0) + errorCard('the review digest', err, 'digest');
    var all = entries();
    var unread = all.filter(isUnread).length;
    var bulk = bulkHtml();
    if (!all.length) return head(unread) + bulk + '<div class="rv-empty">No agent decisions yet.</div>';
    var shown = visible(all);
    var stale = staleNote('digest');
    if (!shown.length) return head(unread) + bulk + stale + '<div class="rv-empty">Nothing to review.</div>';
    return head(unread) + bulk + stale + '<div class="rv-list">' + shown.map(reviewRow).join('') + '</div>';
  }

  function idOf(el) { return el.getAttribute('data-id'); }

  function setFilter(el) {
    filter = el.getAttribute('data-f');
    try { localStorage.setItem(FILTER_KEY, filter); } catch (e) { /* storage blocked */ }
    Studio.repaint('review');
  }

  function toggleMore(el) { expanded[idOf(el)] = !expanded[idOf(el)]; Studio.repaint('review'); }
  function ask(el) { confirming = idOf(el); Studio.repaint('review'); }
  function cancel() { confirming = null; Studio.repaint('review'); }

  // Not optimistic: the row only changes once the server has undone it.
  function confirmUndo(el) {
    var id = idOf(el);
    confirming = null;
    busy[id] = true;
    Studio.repaint('review');
    postJson('/api/pipeline/digest/undo', { id: id }).then(function (body) {
      delete busy[id];
      if (body.entry) over[id] = body.entry;
      toast(id + ' undone', 'ok');
      fetchPipeline(['digest']);
      Studio.repaint('review');
    }, function (err) {
      delete busy[id];
      toast(err.message);
      Studio.repaint('review');
    });
  }

  // Optimistic: the row leaves To review now and comes back if the request fails.
  function markSeen(el) {
    var id = idOf(el);
    seenNow[id] = true;
    Studio.repaint('review');
    postJson('/api/pipeline/digest/seen', { ids: [id] }).then(function () {
      fetchPipeline(['digest']);
    }, function (err) {
      delete seenNow[id];
      toast(err.message);
      Studio.repaint('review');
    });
  }

  Studio.registerPage('review', {
    deps: ['digest', 'session', 'lessons', 'planChanges', 'escalations'],
    actions: {
      'rv-bulk': bulkApprove,
      'rv-bulk-undo': bulkUndo,
      'rv-details': function () { Studio.go('home'); },
      'rv-decide': function () { Studio.go('home'); },
      'rv-filter': setFilter,
      'rv-more': toggleMore,
      'rv-undo': ask,
      'rv-cancel': cancel,
      'rv-confirm': confirmUndo,
      'rv-seen': markSeen,
      'rv-copy': function (el) { copyText(el.getAttribute('data-cmd'), el); }
    },
    render: render,
    skeleton: skeleton
  });
`;
