import { runSuite, createStudio, run, emoji } from './helpers/studio-e2e-fixture.mjs';
import { wrapPage } from '../dist/server/studio-ui/shell/pure.js';
import { pages } from '../dist/server/studio-ui/pages/index.js';

// Run with `npx tsx tests/test-studio-e2e-agents.mjs`.
// Renders the built Agents page over a stubbed live slice, as the shell fills it.
function renderAgents(body) {
  const ctx = createStudio();
  ctx.__body = body;
  run(ctx, `var pipe = { agents: { agents: __body.agents, notRecorded: __body.notRecorded },
    errors: { agents: null }, loaded: { agents: true } };
    var fetchPipeline = function () { return Promise.resolve(); }; Studio.state.view = 'agents';`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'agents').script));
  return ctx.Studio.pages.agents.render({});
}

await runSuite('Studio Agents end-to-end', 'ALL STUDIO AGENTS E2E TESTS PASSED', async ({ c }) => {
  const { ok, match, no, same } = c;
  const agent = (role, state, extra = {}) => ({
    key: role, role, taskId: null, runId: null, provider: 'claude', model: 'sonnet', effort: null,
    state, step: null, doing: 'Idle', stats: { tasks: 0, firstTryRate: null, costUsd: null, runs: 0 }, ...extra,
  });
  // A card per live run or idle role, plain stats, transcript for running work.
  const body = { ok: true, notRecorded: 0, agents: [
    agent('frontend', 'working', { key: 'run-e2', taskId: 'e-2', runId: 'run-e2', doing: 'Title of e-2',
      stats: { tasks: 4, firstTryRate: 0.5, costUsd: 0.75, runs: 4 } }),
    agent('backend', 'idle', { stats: { tasks: 5, firstTryRate: 1, costUsd: null, runs: 5 } }),
    agent('database', 'idle'),
  ] };
  const agentsHtml = renderAgents(body);
  same([...agentsHtml.matchAll(/data-agent="([^"]+)"/g)].map((m) => m[1]).sort(),
    ['backend', 'database', 'run-e2']);
  const card = (key) => {
    const s = agentsHtml.indexOf(`data-agent="${key}"`);
    return agentsHtml.slice(s, agentsHtml.indexOf('</section>', s));
  };
  match(card('database'), /agent-stat-value">-<\/div><div class="agent-stat-label">first try/, 'no data, no rate');
  no(card('database'), /\$/, 'no cost without a recording');
  match(card('run-e2'), /\$0\.75/, 'frontend shows its recorded cost');
  match(card('run-e2'), /data-run="run-e2"/, 'running agent opens its run');
  match(card('backend'), /disabled title="This agent has no recorded run yet"|title="This agent has no recorded run yet"[^>]*disabled/,
    'idle role has a disabled transcript');
  console.log('✔ Agents: cards per role, rates and cost only when recorded');

  // The page renders without emojis or removed features.
  {
    no(agentsHtml, emoji, 'agents has no emojis');
    no(agentsHtml, /Play Simulation|nav-pods|panel-canvas|Cockpit/, 'agents has no removed features');
  }

  // Vocabulary: no old words, no em dash, the raw id stays in data-agent.
  {
    const oldWords = ['Just finished', 'Ready', 'Blocked', 'Nothing ready', 'Abort'];
    const text = agentsHtml.replace(/<[^>]*>/g, ' ').replace(/Blocked after 3 failed checks/g, '');
    for (const w of oldWords) no(text, new RegExp('\\b' + w + '\\b'), `agents shows no "${w}"`);
    no(agentsHtml, /—/, 'agents has no em dash');
    ok(agentsHtml.includes('data-agent="backend"'), 'data-agent keeps the raw id');
    console.log('✔ Agents vocabulary: no old words, no em dash, raw id kept');
  }
});
