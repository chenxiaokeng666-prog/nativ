import assert from 'node:assert/strict';
import { pages } from '../dist/server/studio-ui/pages/index.js';
import vm from 'node:vm';
import { pureScript, wrapPage } from '../dist/server/studio-ui/shell/pure.js';
import { homePage } from '../dist/server/studio-ui/pages/home/index.js';
import { queuePureScript, queueScript } from '../dist/server/studio-ui/shell/queue.js';
import { syncScript } from '../dist/server/studio-ui/shell/sync.js';
import { renderStudioHtml } from '../dist/server/studio-ui.js';
// Local copy of the page harness, importing the built output so plain node can run this file.
const NOW = Date.parse('2026-09-30T12:00:00.000Z');
function createStudio({ now = NOW } = {}) {
  const ctx = vm.createContext({ Date, Math, JSON, Object, Array, String, Number, isNaN, isFinite, parseInt });
  vm.runInContext(pureScript, ctx, { filename: 'studio-shell.js' });
  const order = pages.map((p) => ({ id: p.id, group: p.group, label: p.label, icon: p.icon }));
  vm.runInContext(`Studio.order = ${JSON.stringify(order)}; Studio.now = function () { return ${now}; };`, ctx);
  return ctx;
}
const run = (ctx, code) => vm.runInContext(code, ctx);
function loadModel(ctx, api) {
  ctx.__api = api;
  vm.runInContext('Studio.setModel(Studio.buildModel(__api));', ctx);
  return vm.runInContext('Studio.model', ctx);
}
function renderPage(pageId, api, { state, width = 1200, now = NOW } = {}) {
  const page = pages.find((p) => p.id === pageId);
  if (!page) throw new Error(`No page module "${pageId}"`);
  const ctx = createStudio({ now });
  loadModel(ctx, api);
  if (state) Object.assign(ctx.Studio.state, state);
  vm.runInContext(wrapPage(page.script), ctx, { filename: `page-${pageId}.js` });
  ctx.__width = width;
  return vm.runInContext(
    `(function () { var def = Studio.pages['${pageId}'];
      return def.render({ model: Studio.model, state: Studio.state, fmt: Studio.fmt,
        ui: Studio.ui, width: __width }); })()`,
    ctx,
  );
}

// Run with `npx tsx tests/test-studio-queue-ui.mjs`: queue chip, Home header controls and banner, no DOM.
console.log('--- Studio queue control ---');

const iso = (ms) => new Date(ms).toISOString();
const queue = (extra) => ({
  running: true, state: 'running', milestoneId: 'm27', branch: 'nativ/m27', concurrency: 2,
  resumeAt: null, holding: [], activeRuns: [{ runId: 'r1' }, { runId: 'r2' }], ...extra,
});

function shell() {
  const ctx = createStudio();
  vm.runInContext(queuePureScript, ctx);
  return ctx;
}
const view = (ctx, q) => {
  ctx.__q = q;
  return JSON.parse(vm.runInContext('JSON.stringify(Studio.queueChipView(__q))', ctx));
};

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok - ' + name); };

test('chip states and copy', () => {
  const ctx = shell();
  assert.equal(view(ctx, null).label, 'Queue off');
  assert.equal(view(ctx, queue({ running: false, state: 'stopped' })).label, 'Queue off');
  assert.equal(view(ctx, queue()).label, 'Queue running m27 2/2');
  const paused = view(ctx, queue({ state: 'paused_limit', resumeAt: iso(NOW + 3600_000) }));
  assert.match(paused.label, /^Queue paused until \d\d:\d\d$/);
  assert.equal(paused.tone, 'warn');
  const holding = view(ctx, queue({ state: 'holding', holding: [{ taskId: 'task-3', why: 'attempts' }] }));
  assert.equal(holding.label, 'Queue holding');
  assert.equal(holding.tone, 'warn');
  assert.match(holding.title, /task-3/);
  const done = view(ctx, queue({ running: false, state: 'done' }));
  assert.deepEqual([done.label, done.tone], ['Queue done', 'ok']);
});

test('chip renderer is exported for reuse', () => {
  const ctx = shell();
  ctx.__q = queue();
  const html = vm.runInContext('Studio.queueChip(__q)', ctx);
  assert.match(html, /class="queue-chip"[^>]*>Queue running m27 2\/2</);
});

test('long pause banner needs more than 24 hours', () => {
  const ctx = shell();
  const text = (q) => { ctx.__q = q; return vm.runInContext('Studio.queueLongPause(__q, ' + NOW + ')', ctx); };
  assert.equal(text(queue({ state: 'paused_limit', resumeAt: iso(NOW + 3600_000) })), '');
  assert.match(text(queue({ state: 'paused_limit', resumeAt: iso(NOW + 30 * 3600_000) })),
    /^Usage limit reached\. The queue resumes on \w{3} \d+ \w{3} at \d\d:\d\d\.$/);
  assert.equal(text(queue()), '');
});

test('Home header carries the queue controls for the owner only', () => {
  const ctx = createStudio();
  vm.runInContext(queuePureScript, ctx);
  loadModel(ctx, { milestones: [{ id: 'm1', name: 'M', tasks: [] }], runs: [], status: { styleDecisions: [] }, escalations: [], logTail: {},
  });
  vm.runInContext(wrapPage(homePage.script), ctx);
  const html = (pipe) => {
    ctx.pipe = pipe;
    return vm.runInContext(
      "Studio.pages.home.render({ model: Studio.model, state: Studio.state, fmt: Studio.fmt, ui: Studio.ui })", ctx);
  };
  const owner = html({ queue: queue(), session: { human: true } });
  const head = owner.slice(0, owner.indexOf('bento-grid'));
  assert.match(head, /class="ui-head-actions"/);
  assert.match(head, /data-act="home-pause"[^>]*>(<span[^]*?<\/span>)?Pause all after step</);
  assert.match(head, /data-act="home-stop-menu"[^>]*>Stop queue</);
  assert.doesNotMatch(head, /home-run/);
  const off = html({ queue: queue({ running: false, state: 'stopped' }), session: { human: true } });
  assert.match(off, /data-act="home-run"[^>]*>(<span[^]*?<\/span>)?Run queue</);
  assert.ok(off.indexOf('home-pause') < off.indexOf('home-run'));
  assert.doesNotMatch(owner, /data-sec="queue"/);
  assert.doesNotMatch(html({ queue: queue(), session: { human: false } }), /home-run|home-pause|home-stop/);
  assert.doesNotMatch(html({ queue: null }), /home-stop/);
});

test('top bar markup keeps only the banner', () => {
  const page = renderStudioHtml({ version: '1.0.0' });
  assert.ok(page.includes('id="queue-banner"'));
  assert.ok(page.includes('id="queue-banner-text"'));
  assert.ok(!page.includes('id="btn-find"') && !page.includes('id="btn-theme"'));
  for (const id of ['queue-chip', 'queue-start', 'queue-stop', 'queue-stop-now', 'btn-dispatch-next']) {
    assert.ok(!page.includes('id="' + id + '"'), id);
  }
});

test('mutations toast failures and Home shows pending labels', () => {
  assert.ok(queueScript.includes('toast(e.message)'));
  assert.ok(queueScript.includes('Stop now? Running tasks go back to pending.'));
  assert.ok(syncScript.includes("'queue_change': ['queue']"));
  assert.ok(homePage.script.includes("'Starting...'") && homePage.script.includes("'Stopping...'"));
});

test('scripts parse', () => {
  new Function(queuePureScript);
  new Function(queueScript);
  new Function(syncScript);
});

console.log(`\nok: studio queue control (${passed} tests)`);
