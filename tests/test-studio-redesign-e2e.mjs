import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { startStudioServer } from '../dist/server/studio-server.js';
import { renderStudioHtml } from '../dist/server/studio-ui.js';
import { paletteScript } from '../dist/server/studio-ui/shell/palette.js';
import { routerScript } from '../dist/server/studio-ui/shell/router.js';
import { pulseScript } from '../dist/server/studio-ui/shell/pulse.js';
import { pureScript, wrapPage } from '../dist/server/studio-ui/shell/pure.js';
import { pages } from '../dist/server/studio-ui/pages/index.js';
// Local copy of the page harness, importing the built output so plain node can run this file.
const NOW = Date.parse('2026-09-30T12:00:00.000Z');
function createStudio({ now = NOW } = {}) {
  const ctx = vm.createContext({ Date, Math, JSON, Object, Array, String, Number, isNaN, isFinite, parseInt });
  vm.runInContext(pureScript, ctx, { filename: 'studio-shell.js' });
  const order = pages.map((p) => ({
    id: p.id, group: p.group, label: p.label, icon: p.icon, nav: p.nav,
  }));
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

// Run with `npx tsx tests/test-studio-redesign-e2e.mjs`.
// Serves a fixture project through the real Studio server, then renders the new pages from
// the real API responses (no DOM: pages run in node:vm through the harness).
console.log('--- Studio redesign end-to-end regression ---');

const MIN = 60_000;
const iso = (minsAgo) => new Date(NOW - minsAgo * MIN).toISOString();
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };
const eq = (a, b, msg) => { assert.equal(a, b, msg); checks++; };
const match = (s, re, msg) => { assert.match(s, re, msg); checks++; };
const no = (s, re, msg) => { assert.doesNotMatch(s, re, msg); checks++; };
const same = (a, b, msg) => { assert.deepEqual(a, b, msg); checks++; };

function task(id, status, agent, deps = [], extra = {}) {
  return {
    id, title: `Title of ${id}`, status, assignedSubagent: agent, dependencies: deps,
    targetFiles: [`src/${id}.ts`], verificationCommand: 'true', notes: extra.notes || '',
    complexity: 'standard', acceptanceCriteria: [],
  };
}
const ids = (prefix, n, status, agent) =>
  Array.from({ length: n }, (_, i) => task(`${prefix}-${i + 1}`, status, agent));

const STUCK_REASON = 'Verification failed after 3 attempts: heading not found.';
const m1 = { id: 'm1', name: 'Foundation: project setup', status: 'completed',
  tasks: ids('f', 9, 'completed', 'backend') };
const m2Tasks = [
  task('d-1', 'completed', 'backend'),
  task('d-2', 'completed', 'backend', ['d-1']),
  task('d-3', 'completed', 'frontend', ['d-2']),
  task('d-4', 'completed', 'frontend', ['d-3']),
  task('d-5', 'completed', 'backend', ['d-4']),
  task('d-6', 'completed', 'backend'),
  task('d-7', 'completed', 'frontend'),
  task('e-2', 'in_progress', 'frontend', ['d-2']),
  task('e-3', 'blocked', 'database', ['d-2'], { notes: STUCK_REASON }),
  task('e-4', 'pending', 'backend', ['d-3', 'f-1']),
  task('e-5', 'pending', 'backend', ['e-2']),
  task('e-6', 'pending', 'backend', ['e-4', 'd-3']),
];
const m2 = { id: 'm2', name: 'Build: the engine', status: 'in_progress', tasks: m2Tasks };
const m3 = { id: 'm3', name: 'Later: polish', status: 'pending',
  tasks: [task('l-1', 'pending', 'frontend', ['e-4'])] };

const usage = (cost) => ({
  model: 'claude-sonnet-4-5', turns: 2, inputTokens: 1000, outputTokens: 500,
  cacheCreationTokens: 0, cacheReadTokens: 4000, thinkingTokens: 0, costUsd: cost,
});
function record(id, agent, startAgo, durMin, extra = {}) {
  return {
    taskId: id, title: `Title of ${id}`, assignedSubagent: agent, status: 'completed',
    startedAt: iso(startAgo), completedAt: iso(startAgo - durMin), durationMs: durMin * MIN, ...extra,
  };
}
const records = [
  record('f-1', 'backend', 900, 4),
  record('f-2', 'backend', 880, 4, { actualUsage: usage(0.5) }),
  record('f-3', 'backend', 860, 4),
  record('d-1', 'backend', 300, 5, {
    actualUsage: usage(0.42),
    verification: { command: 'true', durationMs: 38_000, exitCode: 0, skipped: false },
  }),
  record('d-2', 'backend', 290, 5),
  // A 85 minute idle stretch follows d-2, so the timeline squeezes it.
  record('d-3', 'frontend', 200, 5, { actualUsage: usage(0.3) }),
  record('d-4', 'frontend', 195, 5),
  record('d-5', 'backend', 190, 5),
  { taskId: 'e-2', title: 'Title of e-2', assignedSubagent: 'frontend', status: 'in_progress',
    startedAt: iso(2), durationMs: 0 },
];
const escalation = {
  id: 'esc-1', taskId: 'e-3', status: 'pending_review', timestamp: iso(30),
  reason: 'The check keeps failing', proposedPatch: { op: 'ADD', path: 'x.columns.y' },
};

const tempDirs = [];
let studio;
const fetchJson = async (p) => {
  const res = await fetch(`${studio.url}${p}`);
  eq(res.status, 200, `${p} answers 200`);
  return res.json();
};
const toApi = (tasks, statusBody, telemetry, runs, esc) => ({
  milestones: tasks.milestones, status: statusBody.pipeline,
  telemetry: { summary: telemetry.summary || {}, taskBreakdowns: telemetry.taskBreakdowns },
  runs: runs.runs, escalations: esc.escalations, logTail: {},
});
const between = (html, from, to) => {
  const a = html.indexOf(from);
  ok(a >= 0, `found ${from}`);
  const b = html.indexOf(to, a + from.length);
  return html.slice(a, b < 0 ? undefined : b);
};
const idsIn = (html, col) => {
  const start = html.indexOf(`data-col="${col}"`);
  const end = html.indexOf('data-col=', start + 10);
  const part = html.slice(start, end === -1 ? html.indexOf('Other milestones') : end);
  return [...part.matchAll(/data-task="([^"]+)"/g)].map((m) => m[1]);
};
const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

// Renders the Agents page after its fetch resolved with the given body.
let agentsHtml = '';
async function loadAgents(body) {
  const ctx = createStudio();
  const empty = { milestones: [], status: { styleDecisions: [] }, telemetry: {}, runs: [] };
  loadModel(ctx, { ...empty, escalations: [], logTail: {} });
  ctx.__body = body;
  run(ctx, 'var api = function () { return Promise.resolve(__body); }; var toast = function () {};');
  run(ctx, wrapPage(pages.find((p) => p.id === 'agents').script));
  const def = ctx.Studio.pages.agents;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return def.render({ model: ctx.Studio.model, state: ctx.Studio.state, fmt: ctx.Studio.fmt, ui: ctx.Studio.ui });
}
try {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-studio-e2e-')));
  tempDirs.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'));
  const writeAi = (name, data) => fs.writeFileSync(
    path.join(dir, '.ai', name), typeof data === 'string' ? data : JSON.stringify(data, null, 2), 'utf8');
  writeAi('context.md', '# Context\n');
  writeAi('master_plan.json', {
    version: '1.0.0', projectName: 'e2e-fixture', lastUpdated: new Date().toISOString(),
    overallStatus: 'in_progress', activeMilestoneId: 'm2', milestones: [m1, m2, m3],
  });
  writeAi('telemetry.json', {
    version: '1.0.0', projectName: 'e2e-fixture', lastUpdated: new Date().toISOString(),
    modelTierDefault: 'claude-sonnet-4-5', tasks: records,
    summary: { totalTasksCompleted: 8, totalDurationMs: 0, estimatedTotalTokens: 0,
      estimatedTotalCostUsd: 0, verificationPassRate: 1, totalVerificationsRun: 1,
      totalVerificationsPassed: 1, circuitBreakerTrips: 0 },
  });
  writeAi('escalation.json', { escalations: [escalation] });

  studio = await startStudioServer({
    port: 0, cwd: dir, connections: { dev: null, prod: null },
    html: () => renderStudioHtml({ version: '9.9.9' }),
  });

  const res = await fetch(`${studio.url}/`);
  const served = await res.text();
  eq(res.status, 200, 'GET / answers 200');
  const [tasksBody, telemetry, escBody, statusBody, runsBody] = await Promise.all([
    fetchJson('/api/pipeline/tasks'),
    fetchJson('/api/pipeline/telemetry/detailed'),
    fetchJson('/api/pipeline/escalations?status=pending_review'),
    fetchJson('/api/pipeline/status'),
    fetchJson('/api/pipeline/tasks/runs'),
  ]);
  eq(escBody.escalations.length, 1, 'one pending escalation is served');
  ok(escBody.escalations[0].proposedPatch, 'the escalation carries its proposed patch');
  const api = toApi(tasksBody, statusBody, telemetry, runsBody, escBody);
  console.log('✔ Fixture served through the real server, all five endpoints answer');

  // 1. Served page: sidebar entries, removed pages, no simulation, scripts parse, no emojis, same origin.
  {
    const order = JSON.parse(/Studio\.order = (\[.*?\]);/.exec(served)[1]);
    same(order.filter((p) => p.nav !== false).map((p) => p.id), [
      'home', 'activity', 'review', 'tasks', 'flow', 'agents', 'worktrees', 'benchmarks', 'models', 'scorecard', 'database'],
      'eleven sidebar entries');
    same([...new Set(order.map((p) => p.group))].length, 3, 'three groups');
    const ctx = createStudio();
    loadModel(ctx, api);
    const side = run(ctx,
      'Studio.sidebarHtml({ model: Studio.model, view: "home", worktreeCount: 0, benchmarkText: "" })');
    same([...side.matchAll(/nav-glabel">([^<]+)</g)].map((m) => m[1]), ['Now', 'Project', 'System']);
    eq((side.match(/data-go="/g) || []).length, 11, 'eleven sidebar buttons');
    for (const gone of [
      'nav-pods', 'panel-pods', 'panel-canvas', 'nav-canvas', 'Play Simulation', '/api/pipeline/simulation/',
    ]) {
      ok(!served.includes(gone), `served page has no ${gone}`);
    }
    for (const id of ["home", "tasks", "flow", "agents"]) {
      ok(served.includes(`id="panel-${id}"`), `panel-${id} present`);
    }
    const scripts = [...served.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    ok(scripts.length > 0, 'inline scripts found');
    for (const code of scripts) assert.doesNotThrow(() => new vm.Script(code), 'inline script parses');
    checks++;
    no(served, emoji, 'served page has no emojis');
    no(served, /<link[^>]+href|<script[^>]+src=|@import|@font-face/i, 'no linked or imported assets');
    no(served, /(?:src|href|action)="https?:\/\//i, 'no attribute loads another origin');
    no(served, /url\(\s*['"]?(?:https?:)?\/\//i, 'no css url() from another origin');
    no(scripts.join('\n'), /fetch\(\s*['"]https?:/, 'client fetches only same-origin paths');
    console.log('✔ Served page: 8 entries in 3 groups, removed pages gone, scripts parse, same origin');
  }

  // 2. Tasks: active milestone only, lanes by state, notes on each card.
  {
    const html = renderPage('tasks', api);
    match(html, /<option value="m2" selected>/, 'defaults to the active milestone');
    const lane = (key) => {
      const start = html.indexOf(`data-col="${key}"`);
      const next = html.indexOf('data-col="', start + 10);
      const part = html.slice(start, next < 0 ? undefined : next);
      return [...part.matchAll(/data-tid="([^"]+)"/g)].map((m) => m[1]);
    };
    ok(!/data-tid="(f-\d|l-1)"/.test(html), 'board shows only the selected milestone');
    same(lane('waiting'), ['e-3', 'e-4', 'e-5', 'e-6']);
    same(lane('working'), ['e-2']);
    same(lane('checking'), []);
    same(lane('done').length, 7, 'Done lane lists every finished task');
    match(html, /after e-2/, 'waiting names its unfinished dependency');
    match(html, /after [^<]*e-4/);
    no(html, /after [^<]*f-1/, 'finished cross-milestone dependency is not waited on');
    match(html, /try 1 of/, 'running card shows its attempt');
    match(html, />paused</, 'stuck card');
    match(html, /data-act="tasks-open"/, 'a card opens the inspector');
    console.log('✔ Tasks: active milestone only, lanes by state, notes on each card');
  }

  // 3. Flow: one milestone, no cross-milestone link, implied links hidden, timeline gap and untimed.
  {
    const html = renderPage('flow', api, { state: { milestoneId: 'm2' } });
    const drawn = [...html.matchAll(/<button[^>]*data-id="([^"]+)"/g)].map((m) => m[1]).sort();
    same(drawn, m2Tasks.map((t) => t.id).sort(), 'only m2 tasks are drawn');
    ok(!/f-1|l-1/.test(html), 'no task or link from another milestone');
    no(html, /data-from="f-1"|data-to="l-1"|data-from="e-4" data-to="l-1"/, 'no cross-milestone link');
    no(html, /simulat|scenario|Play/i, 'no simulation controls');
    eq((html.match(/<path class="wire/g) || []).length, 9, 'nine links inside m2 with the implied one hidden');
    no(html, /data-from="d-3" data-to="e-6"/, 'implied link hidden by default');
    match(html, /Show 1 implied link</, 'implied link counter');
    const other = renderPage('flow', api, { state: { milestoneId: 'm3' } });
    match(other, /data-id="l-1"/);
    ok(!other.includes('e-4'), 'm3 draws no link to its dependency in m2');
    const fl = withActions('flow', api, { milestoneId: 'm2' });
    fl.act('flow-mode', { getAttribute: () => 'timeline' });
    const t = fl.render();
    const gaps = [...t.matchAll(/data-gap="(\d+)"/g)].map((m) => Number(m[1]));
    ok(gaps.length >= 1 && gaps.includes(85 * MIN), 'the 85 minute idle gap is squeezed');
    match(t, /class="gap-line"/);
    match(t, /Not on the timeline:/, 'untimed tasks are listed');
    const tail = t.slice(t.indexOf('Not on the timeline:'));
    match(tail, /data-task="d-6"/);
    match(tail, /data-task="d-7"/);
    match(t, /class="bar-c"/, 'check strip for the checked task');
    match(t, /class="now-line"/, 'running task reaches the now line');
    console.log('✔ Flow: selected milestone only, implied links hidden, gap squeezed, untimed listed');
  }

  // 4. Home: Mission Control tiles for the active milestone, and the next milestone when one is done.
  {
    const html = renderPage('home', api);
    match(html, /<h1>Mission Control<\/h1>/);
    for (const tile of ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed']) {
      match(html, new RegExp(`data-tile="${tile}"`), `${tile} tile`);
    }
    const ms = between(html, 'data-tile="milestone"', '</section>');
    match(ms, /m2/, 'milestone tile names the active milestone');
    match(ms, /7 done . 1 running . 4 waiting/, 'counts of done, running and waiting');
    match(ms, /7 of 12/, 'progress count');
    const calm = JSON.parse(JSON.stringify(api));
    for (const t of calm.milestones[1].tasks) t.status = 'completed';
    const calmMs = between(renderPage('home', calm), 'data-tile="milestone"', '</section>');
    match(calmMs, /m3 Later: polish/, 'tile moves on to the next milestone');
    match(calmMs, /0 of 1/);
    console.log('✔ Home: Mission Control tiles and milestone progress');
  }

  // 5. Agents: a card per live run or idle role, hyphen-free plain stats, transcript for running work.
  {
    const agent = (role, state, extra = {}) => ({
      key: role, role, taskId: null, runId: null, provider: 'claude', model: 'sonnet', effort: null,
      state, step: null, doing: 'Idle', stats: { tasks: 0, firstTryRate: null, costUsd: null }, ...extra,
    });
    const body = { ok: true, notRecorded: 0, agents: [
      agent('frontend', 'working', { key: 'run-e2', taskId: 'e-2', doing: 'Title of e-2',
        stats: { tasks: 4, firstTryRate: 0.5, costUsd: 0.75 } }),
      agent('backend', 'idle', { stats: { tasks: 5, firstTryRate: 1, costUsd: null } }),
      agent('database', 'idle'),
    ] };
    agentsHtml = await loadAgents(body);
    same([...agentsHtml.matchAll(/data-agent="([^"]+)"/g)].map((m) => m[1]).sort(),
      ['backend', 'database', 'run-e2']);
    const card = (key) => {
      const s = agentsHtml.indexOf(`data-agent="${key}"`);
      return agentsHtml.slice(s, agentsHtml.indexOf('</article>', s));
    };
    match(card('database'), /no first-try rate/, 'no data, no rate');
    no(card('database'), /\$/, 'no cost without a recording');
    match(card('run-e2'), /\$0\.75/, 'frontend shows its recorded cost');
    match(card('run-e2'), /data-act="agents-transcript" data-id="e-2"/, 'running agent opens its transcript');
    no(card('backend'), /agents-transcript/, 'idle role has no transcript');
    console.log('✔ Agents: cards per role, rates and cost only when recorded');
  }

  // 6. All new pages render without emojis or old wording.
  for (const id of ['home', 'tasks', 'flow', 'agents']) {
    const html = renderPage(id, api);
    no(html, emoji, `${id} has no emojis`);
    no(html, /Play Simulation|nav-pods|panel-canvas|Cockpit/, `${id} has no removed features`);
  }
  console.log('✔ Every new page renders from the real API with no emojis or removed features');

  // 7. New vocabulary: no old words, plain agent names, no middle dot or em dash, quiet pulse.
  {
    const oldWords = ['Just finished', 'Ready', 'Blocked', 'Nothing ready', 'Abort'];
    for (const id of ['home', 'tasks', 'flow', 'agents']) {
      const html = renderPage(id, api);
      const text = html.replace(/<[^>]*>/g, ' ').replace(/Blocked after 3 failed checks/g, '');
      for (const w of oldWords) no(text, new RegExp('\\b' + w + '\\b'), `${id} shows no "${w}"`);
      if (id === 'tasks' || id === 'flow') no(html, / · /, `${id} has no middle dot separator`);
      no(html, /—/, `${id} has no em dash`);
    }
    const tasksText = renderPage('tasks', api).replace(/<[^>]*>/g, ' ');
    match(tasksText, /\bBackend\b/, 'agent names are plain');
    no(tasksText, /\b(backend|frontend|database)\b/, 'no raw agent ids in cell text');
    ok(agentsHtml.includes('data-agent="backend"'), 'data-agent keeps the raw id');
    const stub = { addEventListener() {} };
    const pctx = vm.createContext({
      Studio: { onPaint() {} }, pipe: { loaded: {}, escalations: [] },
      live: { mode: 'live' }, $: () => stub, esc: (v) => String(v), location: {},
    });
    const parts = vm.runInContext(`${pulseScript}; pulseParts`, pctx);
    const zero = parts({ loaded: true, offline: false, ms: 'm2 3/7', running: 0, blocked: 0, decisions: 0 });
    eq(vm.runInContext('pulseHtml', pctx)(zero), '', 'pulse strip renders nothing when all counts are zero');
    console.log('✔ Vocabulary: no old words, plain agent names, no middle dot or em dash, quiet pulse');
  }

  // 7. Command palette keys, driven through the real handler in a stubbed page.
  {
    const ctx = createStudio();
    loadModel(ctx, api);
    const els = {};
    const mk = () => ({ hidden: true, innerHTML: '', value: '', textContent: '', listeners: {},
      addEventListener(t, f) { this.listeners[t] = f; }, setAttribute() {}, focus() {} });
    const docListeners = {};
    const opened = [];
    const went = [];
    Object.assign(ctx, {
      $: (id) => (els[id] ||= mk()),
      document: { activeElement: null, body: { contains: () => false }, querySelector: () => null,
        addEventListener: (t, f) => { docListeners[t] = f; } },
      openDetail: (id) => opened.push(id),
      closeDetail: () => {},
      repaintFor: () => {},
    });
    run(ctx, 'Studio.go = function (v) { __went.push(v); };');
    ctx.__went = went;
    run(ctx, `(function () { ${paletteScript}\n __pal = function () { return pal; }; })()`);
    const key = (k, extra = {}) => docListeners.keydown({ key: k, preventDefault() {}, ...extra });
    const sel = () => {
      const tag = [...els['pal-list'].innerHTML.matchAll(/<li[^>]*>/g)]
        .map((m) => m[0]).find((t) => t.includes('aria-selected="true"'));
      return Number(/data-i="(\d+)"/.exec(tag)[1]);
    };
    const items = run(ctx, 'Studio.paletteItems("")').map((i) => (i.page ? i.page.id : i.task.id));
    const n = items.length;
    ok(n >= 3, 'the empty search lists several results');

    key('k', { ctrlKey: true });
    eq(els.pal.hidden, false, 'Ctrl+K opens the palette');
    eq(sel(), 0, 'first result highlighted');
    key('ArrowDown');
    eq(sel(), 1, 'ArrowDown moves the highlight down');
    key('ArrowUp');
    eq(sel(), 0, 'ArrowUp moves it back up');
    key('ArrowUp');
    eq(sel(), n - 1, 'ArrowUp on the first result wraps to the last');
    key('ArrowDown');
    eq(sel(), 0, 'ArrowDown on the last result wraps to the first');
    for (let i = 0; i < n - 1; i++) key('ArrowDown');
    eq(sel(), n - 1, 'ArrowDown reaches the last result');
    eq(run(ctx, '__pal().sel'), n - 1, 'state matches the highlight');
    key('Escape');
    eq(els.pal.hidden, true, 'Esc closes the palette');
    same(opened, [], 'Esc opens nothing');

    key('k', { ctrlKey: true });
    eq(sel(), 0, 'reopening starts at the first result');
    key('ArrowDown');
    key('Enter');
    eq(els.pal.hidden, true, 'Enter closes the palette');
    same(opened.length + went.length, 1, 'Enter opens exactly one result');
    ok(opened.includes(items[1]) || went.includes(items[1]), 'Enter opens the highlighted result');

    key('/');
    eq(els.pal.hidden, false, 'slash opens the palette');
    key('k', { ctrlKey: true });
    eq(els.pal.hidden, true, 'Ctrl+K again closes it');

    key('k', { metaKey: true });
    els['pal-q'].value = 'zzzz-nothing';
    els.pal.listeners.input();
    match(els['pal-list'].innerHTML, /No task matches/, 'empty search shows the empty state');
    key('ArrowDown');
    key('ArrowUp');
    eq(run(ctx, '__pal().sel'), 0, 'arrows stay at 0 when there is nothing to pick');
    const before = opened.length + went.length;
    key('Enter');
    eq(opened.length + went.length, before, 'Enter with no result opens nothing');
    console.log('✔ Palette: Ctrl+K, ArrowDown/ArrowUp with wrapping, Enter opens, Esc closes, empty bounds');
  }

  // 8. Old links redirect, through the real hashchange handler.
  {
    const ctx = createStudio();
    loadModel(ctx, api);
    const els = {};
    const mk = () => ({ hidden: false, textContent: '', addEventListener() {}, setAttribute() {} });
    const listeners = {};
    const location = { hash: '' };
    const history = { replaceState: (a, b, u) => { location.hash = u; } };
    const noop = () => {};
    Object.assign(ctx, {
      $: (id) => (els[id] ||= mk()), location, history, setInterval: noop, fmt: {},
      window: { addEventListener: (t, f) => { listeners[t] = f; }, scrollTo: noop, history },
      paintChrome: noop, paintPage: noop, closeDetail: noop, openDetail: noop, repaintFor: noop,
      pageCtx: noop, fetchPipeline: noop, connectEvents: noop, api: noop, postJson: noop, toast: noop,
      PIPE_PATHS: {}, ALL_PARTS: [],
    });
    const order = JSON.parse(/Studio\.order = (\[.*?\]);/.exec(served)[1]);
    run(ctx, `Studio.order = ${JSON.stringify(order)};`);
    run(ctx, `${order.map((p) => `Studio.pages['${p.id}'] = {};`).join('')}`);
    run(ctx, `(function () { ${routerScript}\n })()`);
    ok(typeof listeners.hashchange === 'function', 'router listens for hashchange');
    ctx.Studio.state.view = 'tasks';
    const cases = [['#canvas', 'flow'], ['#pods', 'agents'], ['#overview', 'home']];
    for (const [hash, view] of cases) {
      location.hash = hash;
      listeners.hashchange();
      eq(ctx.Studio.state.view, view, `${hash} lands on ${view}`);
      eq(location.hash, `#${view}`, `${hash} rewrites the address to #${view}`);
      eq(els['crumb-view'].textContent, order.find((p) => p.id === view).label, `${hash} updates the crumb`);
      ctx.Studio.state.view = 'tasks';
    }
    console.log('✔ Old links: #canvas to #flow, #pods to #agents, #overview to #home');
  }

  console.log(`\n✔ ${checks} Studio redesign end-to-end assertions passed`);
  console.log('ALL STUDIO REDESIGN E2E TESTS PASSED');
} finally {
  if (studio) await studio.close();
  for (const d of tempDirs) {
    try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
  }
  setTimeout(() => {
    console.error('✖ Process still alive 10s after studio.close().');
    process.exit(1);
  }, 10_000).unref();
}

// Loads one page script so its actions can be driven and it can be rendered again.
function withActions(pageId, data, state = {}) {
  const ctx = createStudio();
  loadModel(ctx, data);
  Object.assign(ctx.Studio.state, state);
  ctx.Studio.repaint = () => {};
  ctx.Studio.openTask = () => {};
  ctx.Studio.closeDetail = () => { ctx.Studio.state.focusTaskId = null; };
  run(ctx, wrapPage(pages.find((p) => p.id === pageId).script));
  ctx.__w = 1200;
  const render = () => run(ctx,
    `Studio.pages['${pageId}'].render({ model: Studio.model, state: Studio.state, fmt: Studio.fmt, `
    + `ui: Studio.ui, width: __w })`);
  const act = (name, el = {}) => { ctx.__el = el; run(ctx, `Studio.pages['${pageId}'].actions['${name}'](__el)`); };
  return { ctx, render, act };
}
