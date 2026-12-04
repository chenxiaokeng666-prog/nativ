import assert from 'node:assert/strict';
import { pages } from '../dist/server/studio-ui/pages/index.js';
import vm from 'node:vm';
import { pureScript, wrapPage } from '../dist/server/studio-ui/shell/pure.js';
import { agentsPage } from '../dist/server/studio-ui/pages/agents/index.js';
import { agentsCss } from '../dist/server/studio-ui/pages/agents/styles.js';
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

// Run with `node tests/test-studio-team.mjs`: the Agents page (it replaced Team), no DOM.
console.log('--- Starting Studio Agents page verification ---');

const stats = (tasks, firstTryRate, costUsd) => ({ tasks, firstTryRate, costUsd });
const agent = (role, state, extra = {}) => ({
  key: role, role, taskId: null, runId: null, provider: 'claude', model: 'sonnet', effort: null,
  state, step: null, doing: 'Idle', stats: stats(0, null, null), ...extra,
});
const body = {
  ok: true,
  notRecorded: 2,
  agents: [
    agent('frontend', 'working', {
      key: 'run-f2', taskId: 'f-2', step: 3, doing: 'Writing Title of f-2', effort: 'high',
      stats: stats(4, 0.5, 0.75),
    }),
    agent('qa-tester', 'waiting', { key: 'run-q1', taskId: 'q-1', doing: 'Stuck q-1' }),
    agent('backend', 'idle', { stats: stats(3, 1, null) }),
    agent('database', 'idle'),
  ],
};

async function load(response) {
  const ctx = createStudio();
  const empty = { milestones: [], status: { styleDecisions: [] }, telemetry: {}, runs: [] };
  loadModel(ctx, { ...empty, escalations: [], logTail: {} });
  ctx.__resp = response;
  ctx.__toasts = [];
  vm.runInContext(
    `var api = function () {
      return __resp.failure ? Promise.reject(new Error(__resp.failure)) : Promise.resolve(__resp);
    };
     var toast = function (m) { __toasts.push(m); };`, ctx);
  vm.runInContext(wrapPage(agentsPage.script), ctx, { filename: 'page-agents.js' });
  const def = ctx.Studio.pages.agents;
  const S = ctx.Studio;
  const paint = () => def.render({ model: S.model, state: S.state, fmt: S.fmt, ui: S.ui });
  const before = paint();
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return { ctx, def, before, html: paint(), paint };
}

const { ctx, def, before, html, paint } = await load(body);
const cardOf = (key) => {
  const start = html.indexOf('<article class="agent-card" data-agent="' + key + '"');
  assert.ok(start >= 0, 'card for ' + key);
  return html.slice(start, html.indexOf('</article>', start));
};
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// Loading state first, then one card per live run or idle role
assert.ok(before.includes('class="skeleton"') && !before.includes('agent-card'), 'skeleton while loading');
assert.equal([...html.matchAll(/<article class="agent-card"/g)].length, 4);
assert.ok(html.includes('<h1>Agents</h1>') && !html.includes('<table'), 'cards, no table');

// Name, task id, state word and what it is doing
assert.ok(text(cardOf('run-f2')).includes('Frontend · f-2'), 'running card shows role and task id');
assert.ok(cardOf('run-f2').includes('Working · step 3'), 'working state with step');
assert.ok(cardOf('run-f2').includes('Writing Title of f-2'), 'what it is doing');
assert.ok(cardOf('run-q1').includes('Waiting on you'), 'stuck work asks for the owner');
assert.ok(cardOf('backend').includes('>Idle<') && text(cardOf('backend')).includes('Backend'), 'idle role');
assert.ok(cardOf('run-f2').includes('data-tone="run"') && cardOf('backend').includes('data-tone="neutral"'));

// Provider and model chip, tasks done, first-try rate, cost
assert.ok(text(cardOf('run-f2')).includes('claude · sonnet · effort high'), 'provider, model, effort');
assert.ok(text(cardOf('run-f2')).includes('4 tasks') && text(cardOf('run-f2')).includes('50% first try'));
assert.ok(text(cardOf('run-f2')).includes('$0.75'), 'cost shown');
assert.ok(text(cardOf('backend')).includes('3 tasks') && text(cardOf('backend')).includes('100% first try'));
assert.ok(text(cardOf('database')).includes('0 tasks') && text(cardOf('database')).includes('no first-try rate'));
assert.ok(!cardOf('database').includes('$'), 'no cost without data');

// Inspector link: transcript only for a run with a task, model change for every role
assert.ok(cardOf('run-f2').includes('data-act="agents-transcript" data-id="f-2"'), 'transcript button');
assert.ok(!cardOf('backend').includes('agents-transcript'), 'idle role has no transcript');
assert.ok(cardOf('backend').includes('data-act="agents-model" data-key="backend"'), 'change model');
assert.ok(cardOf('run-f2').includes('data-run="run-f2"'), 'transcript button carries the run id');
const opensTranscript = "Studio.openTranscript(el.getAttribute('data-run'), el.getAttribute('data-id')";
assert.ok(agentsPage.script.includes(opensTranscript), 'opens Transcript');

// Filters count live and idle roles
assert.ok(html.includes('All 4') && html.includes('Working 2') && html.includes('Idle 2'), 'filter counts');
ctx.__el = { getAttribute: () => 'idle' };
def.actions['agents-filter'](ctx.__el);
const idleOnly = paint();
assert.equal([...idleOnly.matchAll(/<article class="agent-card"/g)].length, 2, 'idle filter');
assert.ok(!idleOnly.includes('run-f2'));

// Avatars, tones and chip state
assert.ok(cardOf('run-f2').includes('class="avatar" aria-hidden="true">F<'), 'avatar initial');
assert.ok(cardOf('backend').includes('>B<'), 'idle avatar initial');
assert.ok(cardOf('run-q1').includes('data-tone="warn"'), 'waiting is a warning tone');
assert.ok(html.includes('data-key="all" aria-pressed="true"'), 'All is the default filter');
assert.ok(html.includes('data-key="idle" aria-pressed="false"'), 'Idle chip not pressed');
assert.ok(idleOnly.includes('data-key="idle" aria-pressed="true"'), 'pressed follows the filter');
ctx.__el = { getAttribute: () => 'working' };
def.actions['agents-filter'](ctx.__el);
const workingOnly = paint();
assert.equal([...workingOnly.matchAll(/<article class="agent-card"/g)].length, 2, 'working filter');
assert.ok(workingOnly.includes('run-q1') && !workingOnly.includes('data-agent="database"'));
ctx.__el = { getAttribute: () => 'all' };
def.actions['agents-filter'](ctx.__el);
assert.equal([...paint().matchAll(/<article class="agent-card"/g)].length, 4, 'all filter');
def.actions['agents-model']();
assert.equal(ctx.__toasts.length, 1, 'change model points to settings');
assert.ok(/nativ settings/.test(ctx.__toasts[0]));
assert.ok(text(cardOf('run-q1')).includes('Stuck q-1'), 'stuck work text');
assert.ok(text(cardOf('run-f2')).includes('Writing Title of f-2'));
assert.ok(!cardOf('backend').includes('step'), 'idle card has no step');
assert.ok(html.includes('class="chips"') && html.includes('class="agent-grid"'));
assert.ok(html.includes('Nothing runs as "unknown".'), 'intro in plain words');
assert.ok(html.indexOf('run-f2') < html.indexOf('data-agent="backend"'), 'API order is kept');
assert.ok(cardOf('database').includes('Database'), 'role name capitalised');
assert.ok(cardOf('run-q1').includes('data-id="q-1"'), 'stuck task has a transcript');

// Older tasks without an agent are explained, with a link to Benchmarks
assert.ok(html.includes('2 older tasks show as "Not recorded"') && html.includes('data-act="agents-bench"'));
assert.ok(!(await load({ ...body, notRecorded: 0 })).html.includes('Not recorded'), 'no note at zero');

// Narrow screens: the card grid reflows by itself
assert.ok(agentsCss.includes('auto-fill'), 'grid reflows');

// Plain words only
for (const bad of ['thinking budget', 'token burn', 'phase', 'cockpit', 'teleprompter', 'pod']) {
  assert.ok(!html.toLowerCase().includes(bad), 'no old word: ' + bad);
}
assert.ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(html), 'no emojis');
assert.ok(!/[–—]/.test(html), 'no en or em dashes');

// Failure shows a message and a retry button
const failed = await load({ failure: 'Server unreachable' });
assert.ok(failed.html.includes('Server unreachable') && failed.html.includes('data-act="agents-retry"'));

console.log('✔ Agents page render checks passed');
