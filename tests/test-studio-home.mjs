import assert from 'node:assert/strict';
import vm from 'node:vm';
import { renderPage, createStudio, loadModel, NOW } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';
import { rightPanelCss } from '../src/server/studio-ui/styles/right-panel.ts';

// Run with `npx tsx tests/test-studio-home.mjs`: renders the Home page from fixture data, no DOM.
console.log('--- Starting Studio Home page verification ---');

const iso = (minsAgo) => new Date(NOW - minsAgo * 60_000).toISOString();
const task = (id, status, extra = {}) => ({
  id, title: 'Title of ' + id, status, assignedSubagent: 'backend', dependencies: [], ...extra,
});
const timing = (id, endMinsAgo) => ({
  taskId: id, startedAt: iso(endMinsAgo + 4), completedAt: iso(endMinsAgo), durationMs: 240_000,
});

function calmApi() {
  const done = [];
  for (let i = 1; i <= 8; i++) done.push(task('task-' + i, 'completed'));
  return {
    milestones: [
      { id: 'm1', name: 'Initial Setup', tasks: done.slice(0, 4) },
      { id: 'm2', name: 'Second milestone', tasks: [...done.slice(4), task('task-9', 'pending')] },
    ],
    telemetry: { taskBreakdowns: done.slice(1).map((t, i) => timing(t.id, 10 + i * 30)) },
    runs: [],
    status: { styleDecisions: [] }, escalations: [], logTail: {},
  };
}

function busyApi() {
  return {
    milestones: [{
      id: 'm3', name: 'Busy milestone',
      tasks: [
        task('task-a', 'blocked', { notes: 'Verification failed after 3 attempts: heading missing.' }),
        task('task-b', 'blocked'),
        task('task-c', 'in_progress', { assignedSubagent: 'frontend' }),
        task('task-d', 'pending', { dependencies: ['task-c'] }),
        task('task-e', 'completed'),
        task('task-f', 'pending'),
      ],
    }],
    telemetry: { taskBreakdowns: [timing('task-e', 5), { taskId: 'task-c', startedAt: iso(2) }] },
    runs: [],
    status: { styleDecisions: [] },
    escalations: [
      { id: 'esc-1', taskId: 'task-a', status: 'pending_review', proposedPatch: { op: 'ADD' } },
      { id: 'esc-2', taskId: 'task-b', status: 'pending_review' },
      { id: 'esc-3', taskId: 'task-d', status: 'pending_review', reason: 'Which table should this use?' },
    ],
    logTail: { 'task-c': 'earlier line\n\u001b[32mWriting the home page\u001b[0m\n\n' },
  };
}

// The Needs you section of the right panel for these fixtures (decisions moved out of Home).
const sec = (html) => html;
function decisions(api, human = false) {
  const ctx = createStudio();
  ctx.pipe = { planUi: {}, session: { human }, planChanges: [], lessons: [] };
  loadModel(ctx, api);
  ctx.__props = { cards: [], decisions: ctx.Studio.model.needsYou, rows: [], hasKey: human };
  return vm.runInContext('Studio.right.needsSection(__props)', ctx);
}

// Loads Home with fake route answers (an Error value fails that route) and renders it.
async function tiles(routes, { human = false, data = calmApi() } = {}) {
  const ctx = createStudio();
  ctx.pipe = { session: { human }, planChanges: [], lessons: [], queue: null };
  ctx.api = (path) => {
    const r = routes[path];
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  };
  loadModel(ctx, data);
  vm.runInContext(wrapPage(homePage.script), ctx);
  ctx.Studio.repaint = () => {};
  const def = ctx.Studio.pages.home;
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return def.render({ model: ctx.Studio.model, state: ctx.Studio.state });
}

const agent = (extra = {}) => ({
  key: 'k', role: 'worker', taskId: 'task-1', provider: 'claude', model: 'sonnet-5-5', effort: 'med',
  state: 'working', step: 7, doing: 'Writing the page', stats: { tasks: 1, firstTryRate: null, costUsd: null },
  ...extra,
});
const routes = {
  '/api/pipeline/studio/home': { ok: true, tiles: ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed'] },
  '/api/pipeline/agents': { ok: true, agents: [agent()] },
  '/api/pipeline/benchmarks/summary': { ok: true, measures: [{ id: 'firstTry', value: '88%', last: '81%' }] },
  '/api/pipeline/usage': { ok: true, usage: { share: 0.5 }, resetsAt: new Date(NOW + 130 * 60_000).toISOString() },
  '/api/pipeline/studio/home/stats': { ok: true,
    spend: { weekUsd: 12.5, highestDay: { day: '2026-09-29', usd: 5 } },
    mix: { providers: [
      { provider: 'claude', steps: 3, share: 0.75 },
      { provider: 'gemini', steps: 1, share: 0.25 },
    ] } },
};

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('  ok - ' + name); };

await test('decision queue shows only when decisions exist', () => {
  assert.doesNotMatch(decisions(calmApi()), /Human Decision Required|needs-card/);
  assert.doesNotMatch(renderPage('home', busyApi()), /data-sec="decisions"|Human Decision Required/);
  const q = decisions(busyApi());
  assert.equal((q.match(/class="needs-card decision"/g) || []).length, 3);
  assert.equal((q.match(/Human Decision Required/g) || []).length, 2);
  assert.match(q, /Verification failed after 3 attempts: heading missing\./);
  assert.match(q, /Blocked after 3 failed checks.{0,10}<span class="mono">task-a/);
  assert.doesNotMatch(q, /data-id="task-a"/);
  assert.match(q, /data-act="home-ask" data-id="task-b"/);
  assert.equal((q.match(/data-act="home-start"/g) || []).length, 1);
});

await test('Needs you chip is a real button that opens the panel', async () => {
  const ctx = createStudio();
  loadModel(ctx, busyApi());
  vm.runInContext('Studio.prefs = { rightPanel: false };', ctx);
  vm.runInContext(wrapPage(homePage.script), ctx);
  const html = vm.runInContext(
    `Studio.pages.home.render({ model: Studio.model, state: Studio.state,
      fmt: Studio.fmt, ui: Studio.ui, width: 1200 })`, ctx);
  assert.match(html, /<button type="button" class="home-needs">Needs you · \d+<\/button>/);
  assert.doesNotMatch(html, /class="home-needs"[^>]*role=/);
  const { prefsScript } = await import('../src/server/studio-ui/shell/prefs.ts');
  assert.match(prefsScript, /closest\('\.home-needs'\)\) Studio\.setRightPanel\(true\)/);
  assert.doesNotMatch(prefsScript, /role|tabindex/);
});

await test('empty plan and loading copy', () => {
  const html = renderPage('home', { milestones: [], runs: [], escalations: [], status: { styleDecisions: [] } });
  assert.match(html, /No plan yet\. Ask the architect to design one\./);
  const ctx = createStudio();
  vm.runInContext(wrapPage(homePage.script), ctx);
  const skel = ctx.Studio.pages.home.skeleton();
  assert.equal((skel.match(/skel-row/g) || []).length, 4);
});

await test('no emojis or long dashes in the page', () => {
  const html = renderPage('home', busyApi()) + homePage.script;
  assert.doesNotMatch(html, /[–—]|\p{Extended_Pictographic}/u);
});

await test('a completed task leaves the queue even if its escalation stays open', () => {
  const api = busyApi();
  api.escalations.push({ id: 'esc-4', taskId: 'task-e', status: 'pending_review', reason: 'Old question' });
  const q = decisions(api);
  assert.match(q, /data-fact="needs-you">3</);
  assert.doesNotMatch(q, /task-e/);
  assert.doesNotMatch(q, /Old question/);
});

await test('decision items keep their task and reason hooks', () => {
  const q = decisions(busyApi());
  assert.match(q, /data-need="task-a"/);
  assert.match(q, /data-need="task-b"/);
  assert.match(q, /data-need="task-d"/);
  assert.match(q, /Paused after 3 attempts\./);
  assert.equal((q.match(/See what failed/g) || []).length, 1);
  assert.match(q, /Open task/);
  assert.doesNotMatch(q, /data-act="home-ask" data-id="task-a"/);
  assert.match(q, /<span class="mono">task-a<\/span>/);
});

await test('style decisions join the queue with a copy button and no approve', () => {
  const api = busyApi();
  api.status = { styleDecisions: [{ rule: 'raw-sql', title: 'Raw SQL', count: 2, files: [],
    command: 'nativ style decide raw-sql --follow nativ|codebase' }] };
  const q = decisions(api);
  assert.match(q, /data-fact="needs-you">4</);
  assert.match(q, /data-need="style:raw-sql"/);
  assert.match(q, /data-cmd="nativ style decide raw-sql --follow "/);
  assert.match(q, /nativ style decide raw-sql --follow nativ|codebase/);
  assert.match(q, /data-act="home-copy-style"/);
  assert.ok(q.includes('Code style decision <span class="mono">raw-sql</span>'));
  assert.ok(q.includes('Code style: Raw SQL, 2 files</span>'));
  assert.doesNotMatch(q.slice(q.indexOf('style:raw-sql')), /home-(start|proposal|ask|dispatch)/);
});

await test('styles follow the Ink rules', () => {
  const css = homePage.css;
  assert.doesNotMatch(css, /\.decisions|\.need /);
  assert.match(rightPanelCss, /\.needs-you \.needs-card \{[^}]*border-radius: 14px/);
  assert.match(rightPanelCss, /\.needs-you \.why \{[^}]*color: var\(--fg-2\)/);
  assert.match(css, /\.row \{[^}]*min-height: 36px/);
  assert.doesNotMatch(css, /960px|.dot/);
  assert.match(css, /@media \(max-width: 1024px\)/);
  assert.match(css, /\.progress i \{[^}]*height: 4px/);
  assert.doesNotMatch(css, /border-radius: 12px/);
});

await test('page source parses and has no backticks or template placeholders', () => {
  assert.ok(!homePage.script.includes('`'));
  assert.ok(!homePage.script.includes('${'));
  assert.ok(!homePage.css.includes('`'));
  new vm.Script(wrapPage(homePage.script));
  const loose = homePage.css.split('\n').filter((l) => /^[#.a-z]/i.test(l) && !l.startsWith('#panel-home'));
  assert.deepEqual(loose, []);
});

await test('header names Mission Control and keeps the old section ids out', async () => {
  const html = await tiles(routes);
  assert.match(html, /<h1 class="ui-head-title">Mission Control<\/h1>/);
  assert.match(html, /class="ui-head-context">Milestone m2 · Second milestone · 4 of 5 tasks done</);
  assert.match(html, /class="bento-grid"/);
  assert.doesNotMatch(html, /data-sec="(running|next|milestone|activity)"/);
});

await test('queue buttons show only with the key', async () => {
  const none = await tiles(routes, { human: false });
  assert.doesNotMatch(none, /Pause all after step|Run queue<\/button>/);
  const html = await tiles(routes, { human: true });
  assert.match(html, /data-act="home-pause"[^>]*>(<span[^]*?<\/span>)?Pause all after step</);
  assert.match(html, /data-act="home-run"[^>]*>(<span[^]*?<\/span>)?Run queue</);
});

await test('hidden tiles do not render', async () => {
  const html = await tiles({ ...routes, '/api/pipeline/studio/home': { ok: true, tiles: ['agents', 'feed'] } });
  assert.match(html, /data-tile="agents"/);
  assert.match(html, /data-tile="feed"/);
  for (const id of ['usage', 'first', 'milestone', 'spend', 'mix', 'worktrees']) {
    assert.doesNotMatch(html, new RegExp('data-tile="' + id + '"'));
  }
});

await test('one failing tile does not blank the others', async () => {
  const html = await tiles({ ...routes, '/api/pipeline/agents': new Error('boom') });
  assert.match(html, /data-tile="agents" class="tile span2 row2" data-state="error"/);
  assert.match(html, /boom/);
  assert.match(html, /data-act="retry"/);
  assert.match(html, /data-tile="first" class="tile" data-state="ready"/);
  assert.match(html, /88%/);
  assert.match(html, /data-tile="usage" class="tile" data-state="ready"/);
});

await test('agents tile shows the provider chip and the empty sentence', async () => {
  const html = await tiles(routes);
  assert.match(html, /agent-name">Worker<\/span> <span class="agent-task">· task-1</);
  assert.match(html, /claude · sonnet-5-5 · med/);
  assert.match(html, /Writing the page · step 7/);
  const idle = await tiles({ ...routes, '/api/pipeline/agents': { ok: true, agents: [agent({ state: 'idle' })] } });
  assert.match(idle, /No agents running\. Run queue to start\./);
});

await test('usage tile reads the usage route and says when it resets', async () => {
  const html = await tiles(routes);
  assert.match(html, /50%/);
  assert.match(html, /class="ring-note">Resets in 2h 10m</);
  const none = await tiles({ ...routes, '/api/pipeline/usage': { ok: true, usage: { share: null }, resetsAt: null } });
  assert.match(none, /Usage share not measured yet/);
});

await test('spend and mix tiles read the stats route', async () => {
  const html = await tiles(routes);
  assert.match(html, /\$12\.50/);
  assert.doesNotMatch(html, /\d{4}-\d{2}-\d{2}/, 'no ISO date');
  assert.match(html, /Claude 75% of steps/);
  assert.match(html, /Gemini 25%/);
  const days = { ...routes['/api/pipeline/studio/home/stats'], spend: { weekUsd: 6, highestDay: null,
    days: [{ day: '2026-12-02', usd: 1 }, { day: '2026-12-03', usd: 5 }, { day: '2026-12-04', usd: null }] } };
  const week = await tiles({ ...routes, '/api/pipeline/studio/home/stats': days });
  assert.match(week, /\$6\.00 · Thursday highest/);
  assert.match(week, /Friday: price unknown/);
  assert.doesNotMatch(week, /2026-12/);
  const bare = await tiles({ ...routes, '/api/pipeline/studio/home/stats': { ok: true,
    spend: { weekUsd: null, highestDay: null }, mix: { providers: [] } } });
  assert.match(bare, /price unknown/);
  assert.doesNotMatch(bare, /\$0/);
  assert.match(bare, /No steps yet today\./);
});

await test('milestone tile shows progress and counts', async () => {
  const html = await tiles(routes);
  assert.match(html, /data-tile="milestone"/);
  assert.match(html, /<h3>Milestone m2<\/h3>/);
  assert.match(html, /data-fact="milestone">80%</);
  assert.match(html, /4 done · 0 running · 1 waiting/);
  assert.match(html, /seg seg-done[^>]*flex:4/);
});

await test('feed tile reads activity events, and says so when there are none', async () => {
  const html = await tiles(routes);
  const feed = html.slice(html.indexOf('data-tile="feed"'));
  assert.match(feed, /Nothing has happened yet\./);
  assert.equal((feed.match(/class="feed-row/g) || []).length, 0);
  assert.doesNotMatch(feed, />(completed|started)</);
  assert.doesNotMatch(feed, /Title of task-/);
  const busy = await tiles(routes, { data: busyApi() });
  assert.match(busy, /data-tile="feed"[^]*Nothing has happened yet\./);
  assert.doesNotMatch(busy, /Title of task-c[^]*?Running/);
});

console.log('\n' + passed + ' Studio Home checks passed');
