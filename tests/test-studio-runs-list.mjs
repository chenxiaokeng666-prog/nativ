import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';

// Run with `npx tsx tests/test-studio-runs-list.mjs`: what Transcripts opens, and the list of all runs.
console.log('--- Studio Transcripts: newest live run or the list ---');
const SENTENCE = 'Open a transcript from an agent or a task.';
const T = '2026-12-04T15:03:00Z';
const lane = { id: 'lane-1', label: 'worker', kind: 'runner', role: 'worker', status: 'stopped', elapsedMs: 5000,
  task: { id: 'task-241', title: 'Build it' }, last: null, files: { count: 0, top: [] }, tokens: null,
  runId: 'run-9' };
const runOf = (runId, taskId, status, startedAt) => ({ runId, taskId, status, startedAt });

function open(runs) {
  const ctx = createStudio();
  ctx.urls = [];
  ctx.__runs = runs;
  run(ctx, `var pipe = { runs: __runs, session: { human: true }, errors: {}, loaded: { runs: true } };
    Studio.repaint = function () {}; Studio.go = function () {}; var toast = function () {};
    Studio.hasKey = function () { return true; }; var openConsole = function () {};
    var api = function (url) { __urls.push(url);
      return Promise.resolve({ ok: true, events: [], lanes: [__lane], __events: [] }); };`.replace('__urls', 'this.urls')
      .replace('__lane', 'this.__lane'));
  ctx.__lane = lane;
  run(ctx, wrapPage(pages.find((p) => p.id === 'transcripts').script));
  const page = ctx.Studio.pages.transcripts;
  return { ctx, page };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
async function show(runs) {
  const { ctx, page } = open(runs);
  const first = page.render({});
  page.onShow();
  await settle();
  return { ctx, page, first, html: page.render({}) };
}

// One live run: it opens that run
let r = await show([runOf('run-1', 'task-241', 'running', T)]);
assert.ok(r.ctx.urls[0].includes('transcripts/lane?id=run-1'), 'the live run is fetched');
assert.ok(r.html.includes('Full transcript') && !r.html.includes('runs-list'), 'one live run opens the run');
assert.ok(!r.first.includes(SENTENCE) && !r.html.includes(SENTENCE), 'one live run: no old sentence');

// Several live runs: the newest wins, finished runs are ignored
r = await show([runOf('run-1', 'task-1', 'running', '2026-12-04T10:00:00Z'),
  runOf('run-3', 'task-3', 'done', '2026-12-04T16:00:00Z'),
  runOf('run-2', 'task-2', 'running', '2026-12-04T12:00:00Z')]);
assert.ok(r.ctx.urls[0].includes('id=run-2'), 'the newest live run opens');
assert.ok(r.html.includes('Worker · task-2'), 'its crumb names role and task');
assert.ok(!r.html.includes(SENTENCE), 'several live runs: no old sentence');

// Only finished runs, or no runs: the list opens
for (const runs of [[runOf('run-5', 'task-5', 'done', T)], []]) {
  r = await show(runs);
  assert.ok(r.ctx.urls[0].startsWith('/api/pipeline/activity?windowMinutes='), 'the list is fetched');
  assert.ok(r.html.includes('runs-list') && r.html.includes('Worker · task-241'), 'the list shows a row');
  assert.ok(!r.first.includes(SENTENCE) && !r.html.includes(SENTENCE), 'no old sentence');
  assert.ok(!r.html.includes('Full transcript'), 'no run is opened');
}

// While runs are still loading nothing is decided
{
  const { ctx, page } = open([]);
  run(ctx, 'pipe.loaded.runs = false;');
  assert.ok(!page.render({}).includes(SENTENCE), 'loading: no old sentence');
  assert.ok(!page.render({}).includes('runs-list'), 'loading: no list yet');
}

// All runs always opens the list, even with a live run
r = await show([runOf('run-1', 'task-241', 'running', T)]);
r.ctx.Studio.openRunList();
r.page.onShow();
await settle();
assert.ok(r.page.render({}).includes('runs-list'), 'All runs opens the list');

// A refresh keeps the place: the list stays, and a run once opened stays
r = await show([]);
run(r.ctx, 'pipe.runs = [{ runId: "run-7", taskId: "task-7", status: "running", startedAt: "' + T + '" }];');
assert.ok(r.page.render({}).includes('runs-list'), 'a new live run does not pull the list away');
r = await show([runOf('run-1', 'task-241', 'running', T)]);
run(r.ctx, 'pipe.runs = [{ runId: "run-8", taskId: "task-8", status: "running", startedAt: "2026-12-05T00:00:00Z" }];');
assert.ok(r.page.render({}).includes('Worker · task-241'), 'a newer live run does not replace the open one');

// Open from a row, then the page shows that run
r = await show([]);
r.page.actions['act-open']({ getAttribute: () => 'lane-1' });
r.page.onShow();
assert.ok(r.ctx.urls.at(-1).includes('id=run-9'), 'Open fetches the row run');

console.log('Transcripts opening checks passed');
