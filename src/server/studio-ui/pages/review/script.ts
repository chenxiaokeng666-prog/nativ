import { reviewDecideScript } from './decide.js';
import { reviewRiskScript } from './risk.js';

// Review page client script: groups of items waiting for the owner, as in the canvas.
const reviewMain = String.raw`
  var queue = Studio.reviewQueue;
  var UNDO_MS = 10 * 60 * 1000; // same window as the bulk undo
  var KEYLESS = 'Open Studio from your own terminal to approve.';
  var TAGS = { 'Lesson': 'lesson', 'Plan change': 'plan', 'Digest': 'digest', 'Destructive': 'bad',
    'Credential': 'bad', 'Escalation': 'bad' };
  var snap = null;

  function hasKey() { return !!pipe.session.human; }

  function kindOf(i) {
    if (i.kind) return i.kind;
    return i.tag === 'Escalation' ? 'escalation' : 'plan_change';
  }

  function sourceFrom(i) {
    var s = source(i);
    if (i.kind === 'lesson') return (s.proposedBy || 'agent') + (s.taskId ? ' · ' + s.taskId : '');
    return s.proposedBy || 'agent';
  }

  function escalationTag(e) {
    if (e.type === 'missing_credential') return 'Credential';
    var patch = e.proposedPatch || {};
    return patch.op === 'DROP' ? 'Destructive' : 'Escalation';
  }

  function lowItems() {
    return queue.low.map(function (i) {
      var item = { id: i.id, kind: i.kind, tag: i.tag, text: i.text };
      item.from = sourceFrom(item);
      return item;
    });
  }

  function oneItems() {
    return queue.one.map(function (i) {
      var item = { id: i.id, kind: kindOf(i), tag: i.tag, text: i.text };
      if (item.kind !== 'escalation') return item;
      var e = source(item);
      item.tag = escalationTag(e);
      item.text = e.reason || e.details || i.text;
      return item;
    });
  }

  Studio.reviewItems = function () { return lowItems().concat(oneItems()); };

  // Unread entries an agent or a rule decided; the owner's own are not auto-decisions.
  function digestItem() {
    var auto = pipe.digest.entries.filter(function (e) {
      var kind = e.decider && e.decider.kind;
      return !e.seenAt && (kind === 'agent' || kind === 'rule');
    });
    if (!auto.length) return null;
    var undoable = auto.filter(function (e) { return e.undo && e.undo.status === 'available'; }).length;
    var text = auto.length + (auto.length === 1 ? ' auto-decision' : ' auto-decisions') +
      " you haven't seen yet" + (undoable ? ' (' + undoable + ' can be undone)' : '');
    return { id: 'digest', kind: 'digest', tag: 'Digest', text: text, from: 'review digest' };
  }

  function batchOpen() {
    var b = queue.batch;
    return !!b && (b.pending || (!!b.id && Date.now() - Date.parse(b.at) < UNDO_MS));
  }

  function rowHtml(i, state, mode) {
    var approved = state === 'Approved';
    var proposal = state === 'Waiting for review';
    var acts = '';
    if (proposal && hasKey()) acts = Studio.ui.button({ text: 'Decide', variant: 'primary',
      data: { name: 'id', value: i.id } }).replace('<button ', '<button data-act="rv-decide" ');
    return '<div class="rv-item' + (approved ? ' approved' : '') + '" data-item="' + esc(i.id) + '">' +
      '<div class="rv-row"><span class="rv-tag rv-tag-' + TAGS[i.tag] + '">' + esc(i.tag) + '</span>' +
      '<div class="rv-body"><div class="rv-text">' + esc(i.text) + '</div>' +
      '<div class="rv-from">from ' + esc(i.from) + '</div></div>' + acts +
      '<span class="rv-state' + (approved ? ' ok' : '') + '">' + state + '</span></div>' +
      (mode === 'low' ? expandHtml(i) : '') + '</div>';
  }

  function oneHtml(i) {
    var key = hasKey();
    var id = { name: 'id', value: i.id };
    var details = Studio.ui.button({ text: 'Details', data: id }).replace('<button ', '<button data-act="rv-details" ');
    var decide = Studio.ui.button({ text: 'Decide', variant: 'primary', data: id })
      .replace('<button ', '<button data-act="rv-decide" ');
    return '<div class="rv-item" data-item="' + esc(i.id) + '"><div class="rv-row rv-wrap">' +
      '<span class="rv-tag rv-tag-bad">' + esc(i.tag) + '</span><div class="rv-text rv-grow">' + esc(i.text) +
      '</div><div class="rv-btns">' + details + (key ? decide : '') + '</div></div>' + expandHtml(i) + '</div>';
  }

  function lowRows() {
    var digest = digestItem();
    var tail = digest ? [rowHtml(digest, 'Waiting', 'digest')] : [];
    if (snap && batchOpen()) return snap.map(function (i) { return rowHtml(i, 'Approved', 'low'); }).concat(tail);
    return lowItems().filter(notGone).map(function (i) { return rowHtml(i, 'Waiting for review', 'low'); })
      .concat(tail);
  }

  function notGone(i) { return !gone[i.id]; }

  function lowHead(count) {
    var key = hasKey();
    var markable = key && !batchOpen() && lowItems().length;
    var action = markable ? Studio.ui.button({ text: '✓ Mark all good', size: 'lg' })
      .replace('<button ', '<button data-act="rv-bulk" ') : '';
    var sub = 'Lessons, plan reorders and the review digest. None of them change data or contracts.';
    return '<div class="rv-ghead"><div class="rv-gtext"><h2>Low risk · ' + count + '</h2><div class="rv-gsub">' +
      sub + '</div>' + (key ? '' : '<div class="rv-gsub">' + KEYLESS + '</div>') + '</div>' + action + '</div>';
  }

  function lowGroup() {
    var rows = lowRows();
    var empty = rows.length ? '' : '<div class="rv-empty">Nothing low-risk is waiting.</div>';
    return '<section class="rv-group" data-group="low">' + lowHead(rows.length) + rows.join('') + empty + '</section>';
  }

  function oneGroup() {
    var items = oneItems().filter(notGone);
    if (!items.length) return '';
    return '<section class="rv-group rv-group-bad" data-group="one"><div class="rv-ghead"><div class="rv-gtext">' +
      '<h2>Needs one click each · ' + items.length + '</h2><div class="rv-gsub">Destructive changes, ' +
      'credentials and contract changes are never bulk-approved.</div></div></div>' +
      items.map(oneHtml).join('') + '</section>';
  }

  function bannerHtml() {
    if (!snap || !batchOpen()) return '';
    var undo = hasKey() && queue.batch.id ? Studio.ui.button({ text: 'Undo' })
      .replace('<button ', '<button data-act="rv-bulk-undo" ') : '';
    return '<div class="rv-banner" role="status"><span class="rv-banner-bold">✓ ' + snap.length +
      ' low-risk items approved.</span><span class="rv-banner-sub">You can undo this for 10 minutes.</span>' +
      undo + '</div>';
  }

  function head() {
    var sub = 'Code agents changed, riskiest first, and things agents want you to approve. Low-risk items can be approved together.';
    return '<header class="rv-head"><h1 data-fact="review-count" data-count="' + queue.count + '">Review</h1>' +
      '<div class="rv-sub">' + sub + '</div></header>';
  }

  function skeleton() {
    var row = '<div class="rv-row"><div class="skel" style="width:90%"></div></div>';
    return head() + '<section class="rv-group">' + row + row + '</section>';
  }

  function render() {
    var err = pipe.errors.digest;
    if (err && !pipe.digest.entries.length) return head() + errorCard('the review digest', err, 'digest');
    return '<div class="rv-page">' + head() + bannerHtml() + riskGroup() + lowGroup() + oneGroup() + '</div>';
  }

  function markAllGood() {
    snap = lowItems();
    queue.markAllGood();
  }

  function reasonOf(el) {
    var id = el.getAttribute('data-id');
    var input = el.parentNode.querySelector('.rv-reason');
    reasons[id] = input ? input.value : '';
    return id;
  }

  Studio.registerPage('review', {
    deps: ['digest', 'session', 'lessons', 'planChanges', 'escalations'],
    onShow: loadRisk,
    actions: Object.assign({
      'rv-bulk': markAllGood,
      'rv-bulk-undo': function () { queue.undo(); },
      'rv-details': function (el) { toggle(el, 'details'); },
      'rv-decide': function (el) { toggle(el, 'decide'); },
      'rv-approve': function (el) { decide(reasonOf(el), 'approve'); },
      'rv-reject': function (el) { decide(reasonOf(el), 'reject'); }
    }, riskActions),
    render: render,
    skeleton: skeleton
  });
`;

export const reviewScript = '  var esc = Studio.ui.esc;\n' + reviewDecideScript + reviewRiskScript + reviewMain;
