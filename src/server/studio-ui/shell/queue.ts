// Queue control: chip view and renderer (pure), then the top-bar menu, banner and mutations.
export const queuePureScript = String.raw`
  // ─── Queue control: pure view ──────────────────────────────────────────────
  var QUEUE_BUSY = ['starting', 'running', 'checking', 'stopping'];
  var QUEUE_PAUSED = ['paused_limit', 'paused_owner'];
  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var HOLD_WHY = {
    attempts: 'failed 3 attempts', escalation: 'needs a decision', blocked: 'is blocked',
    merge_conflict: 'has a merge conflict', check_failed: 'failed a check', docs_blocked: 'docs are blocked'
  };
  var QUEUE_DAY_MS = 86400000;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clockOf(iso) {
    var d = new Date(iso);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function dayOf(iso) {
    var d = new Date(iso);
    return DAY_NAMES[d.getDay()] + ' ' + d.getDate() + ' ' + MONTH_NAMES[d.getMonth()];
  }
  function holdReasons(q) {
    return (q.holding || []).map(function (h) { return h.taskId + ' ' + (HOLD_WHY[h.why] || h.why); }).join('; ');
  }

  /** Chip label, tone (ok, warn or none) and tooltip for one QueueStatus. */
  function queueChipView(q) {
    var state = q && q.state;
    if (!q || (!q.running && state !== 'done')) {
      return { label: 'Queue off', tone: '', title: 'The queue is not running' };
    }
    if (state === 'done') return { label: 'Queue done', tone: 'ok', title: 'Every milestone is finished' };
    if (QUEUE_PAUSED.indexOf(state) !== -1) {
      var until = q.resumeAt ? ' until ' + clockOf(q.resumeAt) : '';
      return { label: 'Queue paused' + until, tone: 'warn', title: 'The queue is paused' };
    }
    if (state === 'holding') {
      return { label: 'Queue holding', tone: 'warn', title: holdReasons(q) || 'The queue is holding' };
    }
    var active = (q.activeRuns || []).length;
    var label = 'Queue running ' + (q.milestoneId || '') + ' ' + active + '/' + (q.concurrency || 0);
    return { label: label.replace(/\s+/g, ' '), tone: '', title: 'The queue is running the plan' };
  }

  /** The chip as markup, reused by the top bar and the Home queue line. */
  function queueChipHtml(q) {
    var v = queueChipView(q);
    var esc = Studio.ui.esc;
    return '<span class="queue-chip" data-tone="' + v.tone + '" title="' + esc(v.title) +
      '"' + (v.tone ? ' style="color:var(--' + v.tone + ')"' : '') + '>' + esc(v.label) + '</span>';
  }

  /** Banner text for a pause longer than 24 hours, else an empty string. */
  function queueLongPause(q, now) {
    if (!q || QUEUE_PAUSED.indexOf(q.state) === -1 || !q.resumeAt) return '';
    if (Date.parse(q.resumeAt) - now <= QUEUE_DAY_MS) return '';
    return 'Usage limit reached. The queue resumes on ' + dayOf(q.resumeAt) + ' at ' + clockOf(q.resumeAt) + '.';
  }

  function queueIsRunning(q) { return !!q && q.running === true && q.state !== 'done'; }

  if (typeof Studio !== 'undefined') {
    Studio.queueClock = clockOf;
    Studio.queueChipView = queueChipView;
    Studio.queueChip = queueChipHtml;
    Studio.queueLongPause = queueLongPause;
    Studio.queueIsRunning = queueIsRunning;
  }

`;

export const queueScript = String.raw`  // ─── Queue control: top-bar menu and mutations ─────────────────────────────
  var queueUi = { pending: null, open: false };
  var queueBtn = typeof $ === 'function' ? $('queue-chip') : null;
  var queueMenu = queueBtn ? $('queue-menu') : null;
  var queueDispatchTitle = null;

  function queueSettled() {
    if (!queueUi.pending) return;
    queueUi.pending = null;
    paintQueue();
  }

  function setQueueMenu(open) {
    queueUi.open = open;
    queueMenu.hidden = !open;
    queueBtn.setAttribute('aria-expanded', String(open));
  }

  function queueItem(id, hidden, label, pendingLabel, key) {
    var el = $(id);
    el.hidden = hidden;
    el.disabled = queueUi.pending !== null;
    el.textContent = queueUi.pending === key ? pendingLabel : label;
  }

  function paintQueueMenu(q) {
    var running = queueIsRunning(q);
    queueItem('queue-start', running, 'Start queue', 'Starting...', 'start');
    queueItem('queue-stop', !running, 'Stop after current tasks', 'Stopping...', 'stop');
    queueItem('queue-stop-now', !running, 'Stop now', 'Stopping...', 'stop-now');
  }

  function paintQueueDispatch(q) {
    var btn = $('btn-dispatch-next');
    if (queueIsRunning(q)) {
      if (!btn.disabled) queueDispatchTitle = btn.title;
      btn.disabled = true;
      btn.title = 'The queue is running the plan';
    } else if (btn.disabled) {
      btn.disabled = false;
      btn.title = queueDispatchTitle || '';
    }
  }

  function paintQueue() {
    var q = pipe.queue;
    var v = queueChipView(q);
    var label = $('queue-chip-label');
    label.textContent = v.label;
    label.style.color = v.tone ? 'var(--' + v.tone + ')' : '';
    queueBtn.title = v.title;
    queueBtn.setAttribute('data-state', v.tone || 'idle');
    paintQueueMenu(q);
    paintQueueDispatch(q);
    var text = queueLongPause(q, Date.now());
    $('queue-banner-text').textContent = text;
    $('queue-banner').hidden = !text;
  }

  function startQueue() {
    queueUi.pending = 'start';
    paintQueue();
    return postJson('/api/pipeline/queue/start', {}).then(null, queueFailed);
  }

  function stopQueue(now) {
    queueUi.pending = now ? 'stop-now' : 'stop';
    paintQueue();
    return postJson('/api/pipeline/queue/stop', { now: now }).then(null, queueFailed);
  }

  function queueFailed(e) {
    queueUi.pending = null;
    paintQueue();
    toast(e.message);
  }

  function stopChatAgents() {
    return postJson('/api/pipeline/stop', {}).then(function () {
      toast('Chat agents asked to stop.', 'ok');
    }, function (e) { toast(e.message); });
  }

  function wireQueue() {
  queueBtn.addEventListener('click', function () { setQueueMenu(queueMenu.hidden); });
  $('queue-start').addEventListener('click', function () { setQueueMenu(false); startQueue(); });
  $('queue-stop').addEventListener('click', function () { setQueueMenu(false); stopQueue(false); });
  $('queue-stop-now').addEventListener('click', function () {
    setQueueMenu(false);
    if (window.confirm('Stop now? Running tasks go back to pending.')) stopQueue(true);
  });
  $('queue-stop-chat').addEventListener('click', function () { setQueueMenu(false); stopChatAgents(); });
  document.addEventListener('click', function (e) {
    if (!queueMenu.hidden && !e.target.closest('#q1')) setQueueMenu(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || queueMenu.hidden) return;
    setQueueMenu(false);
    queueBtn.focus();
  });
  // Registered after dispatch.ts, so the disabled state wins over its own title update.
  Studio.onPaint(paintQueue);
  paintQueue();
  }
  // Older test pages have no queue top bar or Studio; a real page always does.
  var queueReady = typeof Studio !== 'undefined' && queueBtn && queueMenu &&
    typeof queueBtn.addEventListener === 'function';
  if (queueReady) wireQueue();

`;
