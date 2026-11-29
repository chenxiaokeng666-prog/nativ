import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel, NOW } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';
import { queuePureScript, queueScript } from '../src/server/studio-ui/shell/queue.ts';
import { syncScript } from '../src/server/studio-ui/shell/sync.ts';
import { renderStudioHtml } from '../src/server/studio-ui.ts';

// Run with `npx tsx tests/test-studio-queue-ui.mjs`: queue chip, Home line and banner, no DOM.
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

test('Home queue line with the ready-branch copy', () => {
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
  const running = html({ queue: queue() });
  assert.match(running, /data-sec="queue"/);
  assert.match(running, /<span class="mono">nativ\/m27<\/span>/);
  assert.ok(running.indexOf('data-sec="queue"') < running.indexOf('data-sec="running"'));
  const ready = html({ queue: queue({ running: false, state: 'done', milestoneId: 'm26', branch: 'nativ/m26' }) });
  assert.match(ready, /m26 is ready on <span class="mono">nativ\/m26</);
  assert.match(ready, /data-act="home-copy-merge" data-cmd="git merge nativ\/m26"/);
  assert.doesNotMatch(html({ queue: null }), /data-sec="queue"/);
});

test('top bar markup and Dispatch lock', () => {
  const page = renderStudioHtml({ version: '1.0.0' });
  const at = (s) => { const i = page.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('id="queue-chip"') < at('id="btn-dispatch-next"'));
  for (const id of ['queue-start', 'queue-stop', 'queue-stop-now', 'queue-stop-chat', 'queue-banner']) at('id="' + id + '"');
  assert.ok(queueScript.includes('The queue is running the plan'));
  assert.ok(queueScript.includes('btn.disabled = true'));
});

test('mutations show pending labels and toast failures', () => {
  assert.ok(queueScript.includes("'Starting...'") && queueScript.includes("'Stopping...'"));
  assert.ok(queueScript.includes('toast(e.message)'));
  assert.ok(queueScript.includes('Stop now? Running tasks go back to pending.'));
  assert.ok(syncScript.includes("'queue_change': ['queue']"));
  assert.ok(queueScript.includes('queueUi.pending = null'));
});

test('scripts parse', () => {
  new Function(queuePureScript);
  new Function(queueScript);
  new Function(syncScript);
});

console.log(`\nok: studio queue control (${passed} tests)`);
