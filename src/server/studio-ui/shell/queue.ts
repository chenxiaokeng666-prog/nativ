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

export const queueScript = String.raw`  // ─── Queue control: long-pause banner, mutations and palette commands ──────
  var queueBanner = typeof $ === 'function' ? $('queue-banner') : null;

  function paintQueue() {
    var text = queueLongPause(pipe.queue, Date.now());
    $('queue-banner-text').textContent = text;
    queueBanner.hidden = !text;
  }

  // The Run queue / Stop queue button lives on Home; the palette commands start and stop here.
  function postQueue(url, body) {
    return postJson(url, body).then(null, function (e) { toast(e.message); });
  }

  function startQueue() { return postQueue('/api/pipeline/queue/start', {}); }

  function stopQueue(now) { return postQueue('/api/pipeline/queue/stop', { now: now }); }

  function stopChatAgents() {
    return postJson('/api/pipeline/stop', {}).then(function () {
      toast('Chat agents asked to stop.', 'ok');
    }, function (e) { toast(e.message); });
  }

  function addQueueCommand(id, label, words, can, run) {
    Studio.commands.add({ id: id, label: label, words: 'queue ' + words, needsKey: true,
      enabled: function () { return can(pipe.queue); }, run: run });
  }

  function wireQueue() {
    var on = queueIsRunning, off = function (q) { return !queueIsRunning(q); };
    addQueueCommand('queue-run', 'Run queue', 'run start', off, startQueue);
    addQueueCommand('queue-stop', 'Stop queue after current tasks', 'stop after', on,
      function () { stopQueue(false); });
    addQueueCommand('queue-stop-now', 'Stop queue now', 'stop now', on, function () {
      if (window.confirm('Stop now? Running tasks go back to pending.')) stopQueue(true);
    });
    addQueueCommand('stop-chat-agents', 'Stop chat agents', 'stop chat agents', function () { return true; },
      stopChatAgents);
    Studio.onPaint(paintQueue);
    paintQueue();
  }
  // Older test pages have no banner or Studio; a real page always does.
  if (typeof Studio !== 'undefined' && queueBanner && Studio.commands) wireQueue();

`;
