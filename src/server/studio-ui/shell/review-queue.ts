// Review queue shared by the sidebar, the right panel and the Review page: Studio.reviewQueue.
export const reviewQueueScript = String.raw`  // ─── Review queue: one source for the rows, the counts and the bulk actions ─
  var RQ_PARTS = ['lessons', 'planChanges', 'escalations', 'digest'];
  var RQ_LOW_KEYS = ['addDependencies', 'removeDependencies', 'notes'];
  var RQ_DECIDED = { approved: true, rejected: true, applied: true };
  var rq = { hidden: {}, batch: null };

  function rqNotHeld(x) { return x.status === 'proposed' && !(x.review && x.review.held); }
  function rqIsLow(c) {
    var keys = Object.keys(c.change || {});
    return rqNotHeld(c) && keys.length > 0 && keys.every(function (k) { return RQ_LOW_KEYS.indexOf(k) >= 0; });
  }

  // Refs of entries the owner or an agent already decided; an undone one is open again.
  function rqDecided() {
    var out = {};
    ((pipe.digest && pipe.digest.entries) || []).forEach(function (e) {
      var undone = e.undo && e.undo.status === 'undone';
      if (RQ_DECIDED[e.decision] && e.ref && !undone) out[e.ref] = true;
    });
    return out;
  }

  function rqOpen(list, decided) {
    return list.filter(function (x) { return !decided[x.id] && !rq.hidden[x.id]; });
  }

  function rqLow() {
    var decided = rqDecided();
    var out = [];
    rqOpen((pipe.lessons || []).filter(rqNotHeld), decided).forEach(function (l) {
      out.push({ id: l.id, kind: 'lesson', tag: 'Lesson', text: l.insight || l.text || l.id });
    });
    rqOpen((pipe.planChanges || []).filter(rqIsLow), decided).forEach(function (c) {
      out.push({ id: c.id, kind: 'plan_change', tag: 'Plan change', text: c.reason || c.summary || c.id });
    });
    return out;
  }

  // Plan changes that touch more than notes and dependencies, and escalations.
  function rqOne() {
    var decided = rqDecided();
    var out = [];
    var changes = (pipe.planChanges || []).filter(function (c) { return rqNotHeld(c) && !rqIsLow(c); });
    rqOpen(changes, decided).forEach(function (c) {
      out.push({ id: c.id, tag: 'Plan change', text: c.reason || c.summary || c.id });
    });
    var pending = (pipe.escalations || []).filter(function (e) {
      return !e.status || e.status === 'pending_review';
    }).map(function (e) { return { id: e.id || e.taskId, text: e.details || e.type || 'Needs a decision' }; });
    rqOpen(pending, decided).forEach(function (e) {
      out.push({ id: e.id, tag: 'Escalation', text: e.text });
    });
    return out;
  }

  function rqChanged() {
    if (typeof refreshUi === 'function') refreshUi(RQ_PARTS);
    else Studio.repaint('review');
  }

  function rqRefetch() {
    return Promise.resolve(fetchPipeline(['lessons', 'planChanges', 'escalations', 'digest']));
  }

  function rqMarkAllGood() {
    var ids = rqLow().map(function (i) { return i.id; });
    if (!ids.length) return;
    ids.forEach(function (id) { rq.hidden[id] = true; });
    var items = ids.map(function (id) { return { ref: id }; });
    rq.batch = { id: null, at: new Date().toISOString(), items: items, pending: true };
    rqChanged();
    postJson('/api/pipeline/review/bulk', { ids: ids }).then(function (r) {
      rq.batch = r.batchId ? { id: r.batchId, at: rq.batch.at, items: items } : null;
      return rqRefetch();
    }, function (err) {
      ids.forEach(function (id) { delete rq.hidden[id]; });
      rq.batch = null;
      toast(err.message);
    }).then(function () {
      rq.hidden = {};
      rqChanged();
    });
  }

  function rqUndo() {
    var saved = rq.batch;
    if (!saved || !saved.id) return;
    rq.batch = null;
    rqChanged();
    postJson('/api/pipeline/review/bulk/undo', { batchId: saved.id }).then(function () {
      toast('Undone', 'ok');
      return rqRefetch();
    }, function (err) {
      var gone = err.code === 'UNDO_EXPIRED' || err.code === 'UNDO_DONE' || err.code === 'BATCH_NOT_FOUND';
      if (!gone) rq.batch = saved;
      toast(err.message);
    }).then(rqChanged);
  }

  Studio.reviewQueue = {
    get low() { return rqLow(); },
    get one() { return rqOne(); },
    get lowCount() { return rqLow().length; },
    get oneCount() { return rqOne().length; },
    get count() { return rqLow().length + rqOne().length; },
    get batch() { return rq.batch; },
    markAllGood: rqMarkAllGood,
    undo: rqUndo
  };

`;
