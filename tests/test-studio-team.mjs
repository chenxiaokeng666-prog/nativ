import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';

// Loads the Agents page with a stubbed live slice and fetch.
function loadAgentsPage(body, { error = null } = {}) {
  const ctx = createStudio();
  ctx.__body = body;
  ctx.__error = error;
  run(ctx, `var __fetched = 0; var pipe = { agents: { agents: __body.agents, notRecorded: __body.notRecorded },
    errors: { agents: __error }, loaded: { agents: true } };
    var fetchPipeline = function () { __fetched++; return Promise.resolve(); };
    Studio.repaint = function () {}; Studio.state.view = 'agents';`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'agents').script));
  const def = ctx.Studio.pages.agents;
  return { ctx, def, html: () => def.render({}), fetched: () => run(ctx, '__fetched') };
}
const click = (attrs, card = {}) => ({
  getAttribute: (n) => attrs[n],
  closest: () => ({ getAttribute: (n) => card[n] }),
});
import { agentsCss } from '../src/server/studio-ui/pages/agents/styles.ts';
import { agentsPage } from '../src/server/studio-ui/pages/agents/index.ts';

// Run with `npx tsx tests/test-studio-team.mjs`: the Agents page, no DOM.
console.log('--- Starting Studio Agents page verification ---');

const stats = (tasks, firstTryRate, costUsd, runs = tasks) => ({ tasks, firstTryRate, costUsd, runs });
const agent = (role, state, extra = {}) => ({
  key: role, role, taskId: null, runId: null, provider: 'claude', model: 'sonnet', effort: null,
  state, step: null, doing: 'Idle', stats: stats(0, null, null, 0), ...extra,
});
const body = {
  ok: true,
  notRecorded: 2,
  agents: [
    agent('frontend', 'working', { key: 'run-f2', taskId: 'f-2', runId: 'run-f2', step: 3,
      doing: 'Writing Title of f-2', effort: 'high', stats: stats(4, 0.5, 0.75) }),
    agent('qa-tester', 'waiting', { key: 'run-q1', taskId: 'q-1', runId: 'run-q1', doing: 'Stuck q-1' }),
    agent('backend', 'idle', { stats: stats(3, 1, null) }),
    agent('pm', 'working', { key: 'main-1', provider: null, model: null, doing: 'Handing out work' }),
    agent('architect', 'idle', { stats: stats(0, null, 1044.19, 40) }),
  ],
};

const { ctx, def, html, fetched } = loadAgentsPage(body);
const page = html();
const cardOf = (key, source = page) => {
  const start = source.indexOf('<section class="agent-card" data-agent="' + key + '"');
  assert.ok(start >= 0, 'card for ' + key);
  return source.slice(start, source.indexOf('</section>', start));
};
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// One card per live run or idle role, in API order, no table
assert.equal([...page.matchAll(/<section class="agent-card"/g)].length, 5);
assert.ok(page.includes('>Agents</h1>') && !page.includes('<table'), 'cards, no table');
assert.ok(page.indexOf('run-f2') < page.indexOf('data-agent="backend"'), 'API order is kept');

// Name, task id, state word and what it is doing
assert.ok(text(cardOf('run-f2')).includes('Frontend worker · f-2'), 'role and task id');
assert.ok(cardOf('run-f2').includes('● Working · step 3'), 'working state with step');
assert.ok(cardOf('run-f2').includes('Writing Title of f-2'), 'what it is doing');
assert.ok(cardOf('run-q1').includes('● Waiting on you'), 'stuck work asks for the owner');
assert.ok(cardOf('backend').includes('● Idle<'), 'idle state word');
assert.equal((text(cardOf('backend')).match(/Idle/g) || []).length, 1, 'Idle shows once');
assert.ok(text(cardOf('backend')).includes('Builds server code'), 'idle card shows the job sentence');
assert.ok(!cardOf('backend').includes('step'), 'idle card has no step');
assert.ok(text(cardOf('run-q1')).includes('Stuck q-1'), 'stuck work text');

// Role words, never raw ids
assert.ok(text(cardOf('main-1')).includes('Project manager'), 'pm reads Project manager');
assert.ok(!/\bPm\b/.test(page), 'no Pm');
assert.ok(!/unknown|not set/.test(page.replace(/<p class="ui-head-sub">.*?<\/p>/, '')), 'no unknown or not set');
assert.ok(cardOf('main-1').includes('model not recorded'), 'main session has one chip');
assert.equal((cardOf('main-1').match(/class="agent-chip"/g) || []).length, 1);
assert.ok(cardOf('run-f2').includes('>effort high<'), 'effort chip');
assert.equal((cardOf('run-f2').match(/class="agent-chip"/g) || []).length, 3, 'three chips');

// Stats: tasks, first try, spend
assert.ok(text(cardOf('run-f2')).includes('4 tasks 50% first try $0.75 spend'), 'stats row');
assert.ok(text(cardOf('backend')).includes('3 tasks 100% first try - spend'), 'no cost without data');
assert.ok(!page.includes('data-agent="database"'), 'only the given agents have cards');
const runsOnly = text(cardOf('architect'));
assert.ok(runsOnly.includes('40 runs') && runsOnly.includes('- first try') && runsOnly.includes('$1,044'),
  'a role with no checked tasks shows runs and spend');
assert.ok(cardOf('architect').includes('title="Estimated from token use at API prices"'), 'spend title');

// Buttons: transcript only with a run, Change model for every card
assert.ok(cardOf('run-f2').includes('data-run="run-f2"') && cardOf('run-f2').includes('data-task-id="f-2"'));
assert.ok(!/<button[^>]*disabled[^>]*>Transcript/.test(cardOf('run-f2')), 'transcript enabled with a run');
assert.ok(/<button[^>]*disabled[^>]*>Transcript/.test(cardOf('backend')), 'transcript disabled without a run');
assert.ok(cardOf('backend').includes('title="This agent has no recorded run yet"'), 'disabled title');
assert.ok(cardOf('backend').includes('data-act="agents-model"'), 'change model');
assert.ok(cardOf('main-1').includes('Change model'), 'main session can change its model');
assert.ok(agentsPage.script.includes('Studio.openTranscript(a.run, a.task)'), 'opens Transcript');

// Pills count live and idle roles, and follow the filter
assert.ok(page.includes('All 5') && page.includes('Working 3') && page.includes('Idle 2'), 'pill counts');
assert.ok(page.includes('data-pill="all" aria-pressed="true"'), 'All is the default');
def.actions['agents-filter'](click({ 'data-pill': 'idle' }));
const idleOnly = html();
assert.equal([...idleOnly.matchAll(/<section class="agent-card"/g)].length, 2, 'idle filter');
assert.ok(!idleOnly.includes('run-f2'));
assert.ok(idleOnly.includes('data-pill="idle" aria-pressed="true"'), 'pressed follows the filter');
def.actions['agents-filter'](click({ 'data-pill': 'working' }));
const working = html();
assert.equal([...working.matchAll(/<section class="agent-card"/g)].length, 3, 'working filter');
assert.ok(working.includes('run-q1') && working.includes('main-1') && !working.includes('data-agent="backend"'));

// An empty filter says so
const none = loadAgentsPage({ agents: [agent('backend', 'idle')], notRecorded: 0 });
none.def.actions['agents-filter'](click({ 'data-pill': 'working' }));
assert.ok(none.html().includes('No agents here right now.'), 'empty filter');
assert.ok(!none.html().includes('agent-card'));

// Actions
run(ctx, 'Studio.go = function (v) { Studio.__went = v; };');
def.actions['agents-model'](click({}, { 'data-role': 'backend' }));
assert.equal(run(ctx, 'Studio.__went'), 'models', 'change model opens Models');
assert.equal(run(ctx, 'Studio.state.modelsRole'), 'backend', 'for that role');
def.actions['agents-bench']();
assert.equal(run(ctx, 'Studio.__went'), 'benchmarks');

// Foot note: real count, hidden at zero
assert.ok(page.includes('2 older tasks show as "Not recorded"') && page.includes('data-act="agents-bench"'));
assert.ok(page.includes('See in Benchmarks'));
assert.ok(!loadAgentsPage({ ...body, notRecorded: 0 }).html().includes('Not recorded'), 'no note at zero');
assert.ok(page.includes('Nothing runs as &quot;unknown&quot;.'), 'intro in plain words');

// Grid reflows and cards use the canvas sizes
assert.ok(agentsCss.includes('auto-fill'), 'grid reflows');
assert.ok(/\.agent-card \{[^}]*padding: 16px;[^}]*border-radius: 16px/.test(agentsCss), 'card box');
assert.ok(/\.agent-avatar-lg \{[^}]*width: 40px;[^}]*border-radius: 12px/.test(agentsCss), 'avatar');

// Plain words only
for (const bad of ['thinking budget', 'token burn', 'phase', 'cockpit', 'teleprompter', 'pod']) {
  assert.ok(!page.toLowerCase().includes(bad), 'no old word: ' + bad);
}
assert.ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(page), 'no emojis');
assert.ok(!/[–—]/.test(page), 'no en or em dashes');
assert.ok(!page.includes('class="state"'), 'the shared state class is gone');

// Failure shows a message and a retry button
const failed = loadAgentsPage({ agents: [], notRecorded: 0 }, { error: 'Server unreachable' });
const failedHtml = failed.html();
assert.ok(failedHtml.includes('Server unreachable') && failedHtml.includes('data-act="agents-retry"'));
failed.def.actions['agents-retry']();
assert.equal(failed.fetched(), 1, 'retry refetches the slice');

console.log('✔ Agents page render checks passed');
