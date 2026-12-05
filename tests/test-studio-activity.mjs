import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { activityScript } from '../src/server/studio-ui/pages/activity/script.ts';
import { activityCss } from '../src/server/studio-ui/pages/activity/styles.ts';
import { runsListScript } from '../src/server/studio-ui/pages/transcript/runs-list.ts';

// Run with `npx tsx tests/test-studio-activity.mjs`: the run list inside Transcripts, in a vm.
console.log('--- Starting Studio run list verification ---');
const NOW = Date.parse('2026-09-30T12:00:00.000Z');
const iso = (secAgo) => new Date(NOW - secAgo * 1000).toISOString();
const lane = (o) => ({
  id: 'l', label: 'worker', kind: 'subagent', role: 'worker', model: null, status: 'active', elapsedMs: 252000,
  task: null, last: null, files: { count: 0, source: 'events', top: [] }, tokens: null, runId: null, ...o,
});
const LANES = [
  lane({ id: 'lane-a', model: 'sonnet', task: { id: 'task-121', title: 'Event <log> writer' },
    last: { at: iso(12), text: 'Edit src/x.ts +42 -3' },
    files: { count: 3, top: [{ path: 'src/a/event-log.ts', added: 120, removed: 0 },
      { path: 'b.ts', added: 1, removed: 2 }, { path: 'c.ts', added: 3, removed: 4 }] } }),
  lane({ id: 'lane-b', label: 'main session', kind: 'main', role: 'pm', status: 'idle',
    last: { at: iso(120), text: 'Agent worker' }, elapsedMs: 1862000 }),
  lane({ id: 'lane-c', kind: 'runner', model: 'haiku', runId: 'r1', task: { id: 'task-122', title: 'Watch' },
    last: { at: iso(40), text: 'nativ task complete' }, tokens: { total: 31004 }, status: 'failed',
    files: { count: 1, top: [{ path: 'watch.ts', added: 150, removed: 0 }] } }),
  lane({ id: 'lane-d', label: 'odd agent', role: 'mystery', status: 'stopped' }),
];
const EVENTS = [
  { at: iso(30), kind: 'tool', src: 'hook', cursor: 'f:1', lane: { id: 'lane-a', role: 'worker' },
    task: { id: 'task-121' }, data: { name: 'Edit', path: 'src/x.ts', added: 42, removed: 3 } },
];

const store = {};
let state;
function makeEnv(body = { lanes: LANES, events: EVENTS }) {
  const ctx = createStudio({ now: NOW });
  state = { urls: [], calls: [], opened: [], body, fail: null };
  ctx.state = state;
  ctx.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  run(ctx, `var pipe = { runs: [], session: { human: true }, errors: {}, loaded: { runs: true } };
    Studio.repaint = function () {}; Studio.go = function () {}; var toast = function () {};
    Studio.hasKey = function () { return true; };
    var api = function (url) { state.urls.push(url);
      return state.fail ? Promise.reject(new Error(state.fail)) : Promise.resolve(state.body); };
    var openConsole = function (id, quiet, tab) { state.calls.push([id, tab]); };
    Studio.openTranscript = function (id, task) { state.opened.push([id, task]); };`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'transcripts').script));
  return ctx;
}
const tick = () => new Promise((r) => setTimeout(r, 5));
const el = (attrs) => ({ getAttribute: (n) => attrs[n] });
async function openList(body) {
  const ctx = makeEnv(body);
  const page = ctx.Studio.pages.transcripts;
  ctx.Studio.openRunList();
  page.onShow();
  await tick();
  return { ctx, page, html: page.render({}) };
}

// Rows name the agent by role and task, never by lane id
let { ctx, page, html } = await openList();
const laneHtml = (h, id) => h.slice(h.indexOf('data-lane-id="' + id + '"')).split('</section>')[0];
const a = laneHtml(html, 'lane-a');
assert.ok(a.includes('Worker · task-121'), 'role and task');
assert.ok(a.includes('sonnet') && a.includes('Event &lt;log&gt; writer'), 'model and escaped title');
assert.ok(a.includes('title="Event &lt;log&gt; writer"') && a.includes('Active') && a.includes('04:12'), 'status');
assert.ok(a.includes('act-st-active') && a.includes('12s ago') && a.includes('Edit src/x.ts +42 -3'), 'last');
assert.ok(a.includes('3 files') && a.includes('event-log.ts +120 -0') && a.includes('c.ts +3 -4'), 'files');
assert.ok(a.includes('tokens -'), 'unknown tokens');
assert.ok(!html.includes('>lane-a<') && !/class="lbl">lane-/.test(html), 'no lane id as a name');
const b = laneHtml(html, 'lane-b');
assert.ok(b.includes('Project manager') || b.includes('PM') || b.includes('Manager'), 'pm role word');
assert.ok(b.includes('No task') && b.includes('2m ago') && b.includes('Idle') && b.includes('31:02'), 'main');
assert.ok(b.includes('>-<'), 'unknown model dash');
const c = laneHtml(html, 'lane-c');
assert.ok(c.includes('Worker · task-122') && c.includes('tokens 31,004'), 'runner lane');
assert.ok(c.includes('Failed') && c.includes('act-st-failed'), 'failed status');
assert.ok(laneHtml(html, 'lane-d').includes('odd agent'), 'unknown role keeps its label');
assert.ok(laneHtml(html, 'lane-d').includes('Done') && laneHtml(html, 'lane-d').includes('act-st-stopped'), 'Done');
assert.ok(html.includes('1 file<'), 'singular file');
assert.ok(!/class="st[ "]/.test(html), 'no shell st class on any row');

// Actions: Open on every row, Console for runners, View changes with a task
const acts = (h) => [...h.matchAll(/data-act="(act-[a-z]+)"/g)].map((m) => m[1]);
assert.deepEqual(acts(a), ['act-open', 'act-changes'], 'worker: open and changes');
assert.deepEqual(acts(c), ['act-open', 'act-console', 'act-changes'], 'runner: all three');
assert.deepEqual(acts(b), ['act-open'], 'no task: open only');
page.actions['act-open'](el({ 'data-lane': 'lane-c' }));
page.onShow();
assert.match(ctx.state.urls.at(-1), /transcripts\/lane\?id=r1&after=0/, 'Open uses the run id');
assert.ok(!page.render({}).includes('runs-list'), 'Open leaves the list');
({ ctx, page, html } = await openList());
page.actions['act-open'](el({ 'data-lane': 'lane-a' }));
page.onShow();
assert.match(ctx.state.urls.at(-1), /transcripts\/lane\?id=lane-a&after=0/, 'Open uses the lane id');
({ ctx, page, html } = await openList());
page.actions['act-console'](el({ 'data-lane': 'lane-c' }));
page.actions['act-changes'](el({ 'data-lane': 'lane-c' }));
assert.equal(JSON.stringify(ctx.state.calls), '[["task-122","logs"],["task-122","diff"]]', 'tabs');

// Feed
assert.ok(html.includes('class="feed"') && html.includes('Edit src/x.ts +42 -3'), 'feed');
assert.match(html, /\d\d:\d\d:\d\d/, 'HH:MM:SS');
assert.ok(html.includes('>Worker<'), 'feed names the role');

// Window pills and what is fetched
assert.equal(ctx.state.urls[0], '/api/pipeline/activity?windowMinutes=30', 'default window');
assert.ok(html.includes('data-pill="30m"') && html.includes('data-pill="2h"') && html.includes('>Today<'), 'pills');
assert.ok(/aria-pressed="true"[^>]*>30m|data-pill="30m" aria-pressed="true"/.test(html), '30m on');
page.actions['act-window'](el({ 'data-pill': '2h' }));
assert.equal(ctx.state.urls.at(-1), '/api/pipeline/activity?windowMinutes=120', '2h fetch');
assert.equal(store['nativ-studio:activity-window'], '2h', 'choice remembered');
await tick();
page.actions['act-window'](el({ 'data-pill': 'today' }));
const d = new Date(NOW);
const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const mins = Number(ctx.state.urls.at(-1).split('=')[1]);
assert.equal(mins, Math.max(1, Math.floor((NOW - midnight) / 60000)), 'Today since midnight');
await tick();
store['nativ-studio:activity-window'] = 'today';
({ ctx, page, html } = await openList());
assert.ok(/data-pill="today" aria-pressed="true"/.test(html), 'saved window used');
store['nativ-studio:activity-window'] = '30m';

// States
ctx = makeEnv();
page = ctx.Studio.pages.transcripts;
ctx.Studio.openRunList();
html = page.render({});
assert.equal((html.match(/class="lane"/g) || []).length, 3, 'three skeleton rows while loading');
({ page, html } = await openList({ lanes: [], events: [] }));
assert.ok(html.includes('No agent activity in the last 30 minutes.'), 'empty copy');
assert.ok(html.includes('Chat agents are recorded after') && html.includes('nativ setup'), 'empty hint');
ctx = makeEnv();
ctx.state.fail = 'boom';
page = ctx.Studio.pages.transcripts;
ctx.Studio.openRunList();
page.onShow();
await tick();
html = page.render({});
assert.ok(html.includes('boom') && html.includes('act-retry'), 'error with Retry');
ctx.state.fail = null;
await page.actions['act-retry']();
assert.ok(page.render({}).includes('data-lane-id="lane-a"'), 'retry loads the rows');
ctx.state.fail = 'offline';
await page.actions['act-window'](el({ 'data-pill': '30m' }));
html = page.render({});
assert.ok(html.includes('Showing the last synced data') && html.includes('data-lane-id="lane-a"'), 'offline');

// The page is gone; the old code is composed by import
assert.ok(!pages.some((p) => p.id === 'activity'), 'no activity page');
assert.ok(runsListScript.includes(activityScript), 'run list script embeds the activity code');
assert.ok(!activityScript.includes('registerPage'), 'the activity code registers no page');
assert.ok(/max-width: 1023px[\s\S]*flex-direction: column/.test(activityCss), 'rows stack below 1024px');
assert.ok(!/#panel-activity/.test(activityCss), 'styles are scoped to Transcripts');
for (const src of [activityScript, activityCss, runsListScript]) {
  assert.ok(!src.includes('`') && !src.includes('${'), 'no backtick or dollar-brace');
  assert.ok(!/[\u2013\u2014]/.test(src), 'no em or en dashes');
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(src), 'no emojis');
}
assert.doesNotThrow(() => new vm.Script(runsListScript), 'script parses');
for (const [i, line] of activityScript.split('\n').entries()) assert.ok(line.length <= 120, 'line ' + (i + 1));

console.log('Run list checks passed');
