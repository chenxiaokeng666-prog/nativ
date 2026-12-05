import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { agentsCss } from '../src/server/studio-ui/pages/agents/styles.ts';

// Run with `npx tsx tests/test-studio-canvas-agents.mjs`.
console.log('--- Studio Agents equals the canvas (Bento-Agents) ---');

function render(agents, notRecorded = 0) {
  const ctx = createStudio();
  ctx.__agents = agents;
  ctx.__n = notRecorded;
  run(ctx, `var pipe = { agents: { agents: __agents, notRecorded: __n }, errors: { agents: null },
    loaded: { agents: true } }; var fetchPipeline = function () {}; Studio.repaint = function () {};`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'agents').script));
  return ctx.Studio.pages.agents.render({});
}
const agent = (key, role, state, extra = {}) => ({
  key, role, taskId: null, runId: null, provider: 'claude-cli', model: 'sonnet-5-5', effort: 'medium',
  state, step: null, doing: '', stats: { tasks: 0, firstTryRate: null, costUsd: null, runs: 0 }, ...extra
});
const card = (html, key) => {
  const start = html.indexOf(`data-agent="${key}"`);
  assert.ok(start >= 0, `card ${key}`);
  return html.slice(start, html.indexOf('</section>', start));
};
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// Idle shows once as a plain word, with the job sentence below, and no shared "state" class
const idle = render([agent('explorer', 'explorer', 'idle')]);
assert.equal((text(card(idle, 'explorer')).match(/Idle/g) || []).length, 1, 'Idle once');
assert.ok(text(card(idle, 'explorer')).includes('Reads the code and reports what exists.'));
assert.ok(!idle.includes('class="state"'), 'no shared state class');
assert.match(agentsCss, /\.agent-state \{ font-size: 12px; \}/, '12px state word, no padding');
console.log('ok idle card');

// Project manager reads in words, never "Pm"
const pm = render([agent('pm', 'pm', 'idle')]);
assert.ok(text(card(pm, 'pm')).includes('Project manager'));
assert.ok(!/\bPm\b/.test(pm));
console.log('ok project manager name');

// A role with no checked tasks shows its runs and spend
const runs = render([agent('architect', 'architect', 'idle',
  { stats: { tasks: 0, firstTryRate: null, costUsd: 1044.19, runs: 40 } })]);
const cells = text(card(runs, 'architect'));
assert.ok(cells.includes('40 runs') && cells.includes('$1,044') && cells.includes('- first try'), cells);
assert.ok(runs.includes('Estimated from token use at API prices'));
console.log('ok runs and spend');

// The main session counts as Working, shows no handed-out task, one chip, beside a worker on that task
const both = render([
  agent('worker-1', 'worker', 'working', { taskId: 'task-241', runId: 'run-241', doing: 'Building' }),
  agent('main-1', 'pm', 'working', { provider: null, model: null, effort: null, doing: 'Handing out work' })
]);
const main = card(both, 'main-1');
assert.ok(both.includes('Working 2'), 'main session counts as Working');
assert.ok(!main.includes('task-241'), 'no task it only handed out');
assert.equal((main.match(/class="agent-chip"/g) || []).length, 1);
assert.ok(main.includes('model not recorded'));
assert.ok(!/unknown|not set/.test(text(both).replace(/Nothing runs as &quot;unknown&quot;\./, '')));
assert.match(main, /title="[^"]+"[^>]*disabled/, 'transcript disabled without a run');
console.log('ok main session');

// Live count fact on the sidebar
const sidebar = run(createStudio(), 'Studio.liveCount([{state:"working"},{state:"idle"}])');
assert.equal(sidebar, 1);
console.log('ok live count');

// Pills and foot note
const pills = render([agent('a', 'worker', 'working'), agent('b', 'verifier', 'idle')], 28);
assert.ok(pills.includes('All 2') && pills.includes('Working 1') && pills.includes('Idle 1'));
assert.ok(pills.includes('28 older tasks show as "Not recorded".'));
assert.ok(!render([agent('a', 'worker', 'idle')], 0).includes('Not recorded'));
assert.match(agentsCss, /\.agents-foot \{[^}]*dashed var\(--line-2\)[^}]*border-radius: 16px/);
console.log('ok pills and foot note');
