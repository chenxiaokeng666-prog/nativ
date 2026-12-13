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

// Run with `npx tsx tests/test-studio-agents.mjs`.
console.log('--- Studio agents page ---');

const body = {
  ok: true,
  notRecorded: 28,
  agents: [
    { key: 'l1', role: 'worker', taskId: 'task-241', runId: 'run-241', provider: 'claude', model: 'sonnet',
      effort: 'med', state: 'working', step: null, doing: 'Editing files',
      stats: { tasks: 44, firstTryRate: 0.67, costUsd: 1.5, runs: 44 } },
    { key: 'verifier', role: 'verifier', taskId: null, runId: null, provider: 'codex', model: null, effort: null,
      state: 'idle', step: null, doing: 'Idle', stats: { tasks: 0, firstTryRate: null, costUsd: null, runs: 0 } },
    { key: 'architect', role: 'architect', taskId: null, runId: null, provider: 'claude', model: 'opus',
      effort: null, state: 'idle', step: null, doing: 'Idle',
      stats: { tasks: 2, firstTryRate: 1, costUsd: 0.2, runs: 2 } },
  ],
};

const { ctx, def, html: render, fetched } = loadAgentsPage(body);
assert.equal(typeof def.onShow, 'function');
def.onShow();
assert.equal(fetched(), 1, 'showing the page refreshes the live slice');

let html = render();
for (const pill of ['All 3', 'Working 1', 'Idle 2']) assert.ok(html.includes(pill), pill);
assert.ok(html.includes('28 older tasks show as "Not recorded"'), 'not recorded count');
assert.ok(html.includes('Worker · task-241'));
assert.ok(html.includes('>44<') && html.includes('67%'));
assert.equal((html.match(/class="agent-card"/g) || []).length, 3);
console.log('ok all');

def.actions['agents-filter'](click({ 'data-pill': 'idle' }));
html = render();
assert.equal((html.match(/class="agent-card"/g) || []).length, 2);
assert.ok(!html.includes('task-241'));
assert.equal((html.match(/● Idle</g) || []).length, 2, 'Idle shows once per idle card');
console.log('ok idle filter');

def.actions['agents-filter'](click({ 'data-pill': 'working' }));
html = render();
assert.equal((html.match(/class="agent-card"/g) || []).length, 1);
assert.ok(html.includes('data-act="agents-transcript"'));
console.log('ok working filter');

run(ctx, 'Studio.openTranscript = function (r, t) { Studio.__opened = [r, t]; };');
def.actions['agents-transcript'](click({}, { 'data-run': 'run-241', 'data-task-id': 'task-241' }));
assert.deepEqual([...run(ctx, 'Studio.__opened')], ['run-241', 'task-241']);
console.log('ok transcript opens the run');

def.actions['agents-filter'](click({ 'data-pill': 'all' }));
assert.match(render(), /disabled title="This agent has no recorded run yet"|title="This agent has no recorded run yet"[^>]*disabled/);
console.log('ok transcript disabled without a run');

ctx.__body = { agents: [], notRecorded: 0 };
const zero = loadAgentsPage({ agents: body.agents, notRecorded: 0 });
assert.ok(!zero.html().includes('Not recorded'));
console.log('ok no note when zero');
