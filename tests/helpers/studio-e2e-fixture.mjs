// Shared fixture for the Studio end-to-end suites: a fixture project served by the real
// Studio server, plus page helpers that run page scripts in node:vm (no DOM).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { startStudioServer } from '../../dist/server/studio-server.js';
import { renderStudioHtml } from '../../dist/server/studio-ui.js';
import { pureScript, wrapPage } from '../../dist/server/studio-ui/shell/pure.js';
import { pages } from '../../dist/server/studio-ui/pages/index.js';

export const NOW = Date.parse('2026-09-30T12:00:00.000Z');
export const MIN = 60_000;
// Skips the check marks U+2713 and U+2714, which the canvas writes as text.
export const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{2712}\u{2715}-\u{27BF}]/u;
export const iso = (minsAgo) => new Date(NOW - minsAgo * MIN).toISOString();

// Assertion helpers that count every check they run.
export function makeChecks() {
  const c = { count: 0 };
  const wrap = (fn) => (...args) => { fn(...args); c.count++; };
  c.ok = wrap((cond, msg) => assert.ok(cond, msg));
  c.eq = wrap((a, b, msg) => assert.equal(a, b, msg));
  c.match = wrap((s, re, msg) => assert.match(s, re, msg));
  c.no = wrap((s, re, msg) => assert.doesNotMatch(s, re, msg));
  c.same = wrap((a, b, msg) => assert.deepEqual(a, b, msg));
  return c;
}

export function createStudio({ now = NOW } = {}) {
  const ctx = vm.createContext({
    Date, Math, JSON, Object, Array, String, Number, isNaN, isFinite, parseInt,
  });
  vm.runInContext(pureScript, ctx, { filename: 'studio-shell.js' });
  const order = pages.map((p) => ({
    id: p.id, group: p.group, label: p.label, icon: p.icon, nav: p.nav,
  }));
  const setup = `Studio.order = ${JSON.stringify(order)}; Studio.now = function () { return ${now}; };`;
  vm.runInContext(setup, ctx);
  return ctx;
}
export const run = (ctx, code) => vm.runInContext(code, ctx);

export function loadModel(ctx, api) {
  ctx.__api = api;
  vm.runInContext('Studio.setModel(Studio.buildModel(__api));', ctx);
  return vm.runInContext('Studio.model', ctx);
}

export function renderPage(pageId, api, { state, width = 1200, now = NOW } = {}) {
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

// Loads one page script so its actions can be driven and it can be rendered again.
export function withActions(pageId, data, state = {}) {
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
  const act = (name, el = {}) => {
    ctx.__el = el;
    run(ctx, `Studio.pages['${pageId}'].actions['${name}'](__el)`);
  };
  return { ctx, render, act };
}

// Renders the Agents page after its fetch resolved with the given body.
export async function loadAgents(body) {
  const ctx = createStudio();
  const empty = { milestones: [], status: { styleDecisions: [] }, telemetry: {}, runs: [] };
  loadModel(ctx, { ...empty, escalations: [], logTail: {} });
  ctx.__body = body;
  run(ctx, 'var api = function () { return Promise.resolve(__body); }; var toast = function () {};');
  run(ctx, wrapPage(pages.find((p) => p.id === 'agents').script));
  const def = ctx.Studio.pages.agents;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  const view = { model: ctx.Studio.model, state: ctx.Studio.state, fmt: ctx.Studio.fmt, ui: ctx.Studio.ui };
  return def.render(view);
}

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
export const m2Tasks = [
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

function writeFixtureProject(dir) {
  fs.mkdirSync(path.join(dir, '.ai'));
  const writeAi = (name, data) => fs.writeFileSync(
    path.join(dir, '.ai', name), typeof data === 'string' ? data : JSON.stringify(data, null, 2), 'utf8');
  const stamp = new Date().toISOString();
  writeAi('context.md', '# Context\n');
  writeAi('master_plan.json', {
    version: '1.0.0', projectName: 'e2e-fixture', lastUpdated: stamp,
    overallStatus: 'in_progress', activeMilestoneId: 'm2', milestones: [m1, m2, m3],
  });
  writeAi('telemetry.json', {
    version: '1.0.0', projectName: 'e2e-fixture', lastUpdated: stamp,
    modelTierDefault: 'claude-sonnet-4-5', tasks: records,
    summary: { totalTasksCompleted: 8, totalDurationMs: 0, estimatedTotalTokens: 0,
      estimatedTotalCostUsd: 0, verificationPassRate: 1, totalVerificationsRun: 1,
      totalVerificationsPassed: 1, circuitBreakerTrips: 0 },
  });
  writeAi('escalation.json', { escalations: [escalation] });
}

const toApi = (tasks, statusBody, telemetry, runs, esc) => ({
  milestones: tasks.milestones, status: statusBody.pipeline,
  telemetry: { summary: telemetry.summary || {}, taskBreakdowns: telemetry.taskBreakdowns },
  runs: runs.runs, escalations: esc.escalations, logTail: {},
});

// Starts a real Studio server on its own port and temp folder. `setupChecks` counts the
// fixture assertions made here; the shell suite counts them.
export async function startFixture() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-studio-e2e-')));
  writeFixtureProject(dir);
  const studio = await startStudioServer({
    port: 0, cwd: dir, connections: { dev: null, prod: null },
    html: () => renderStudioHtml({ version: '9.9.9' }),
  });
  let setupChecks = 0;
  const eq = (a, b, msg) => { assert.equal(a, b, msg); setupChecks++; };
  const fetchJson = async (p) => {
    const res = await fetch(`${studio.url}${p}`);
    eq(res.status, 200, `${p} answers 200`);
    return res.json();
  };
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
  assert.ok(escBody.escalations[0].proposedPatch, 'the escalation carries its proposed patch');
  setupChecks++;
  const api = toApi(tasksBody, statusBody, telemetry, runsBody, escBody);
  console.log('✔ Fixture served through the real server, all five endpoints answer');
  const close = async () => {
    await studio.close();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* ignore */ }
    setTimeout(() => {
      console.error('✖ Process still alive 10s after studio.close().');
      process.exit(1);
    }, 10_000).unref();
  };
  return { served, api, close, setupChecks };
}

// Runs one suite body against a fresh fixture, then prints the count and closes the server.
export async function runSuite(title, doneLine, body, { countSetup = false } = {}) {
  console.log(`--- ${title} ---`);
  const c = makeChecks();
  const fx = await startFixture();
  try {
    await body({ c, ...fx });
    console.log(`\n✔ ${c.count + (countSetup ? fx.setupChecks : 0)} ${title} assertions passed`);
    console.log(doneLine);
  } finally {
    await fx.close();
  }
}
