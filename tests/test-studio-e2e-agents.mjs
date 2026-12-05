import { runSuite, renderPage, loadAgents, emoji } from './helpers/studio-e2e-fixture.mjs';

// Run with `npx tsx tests/test-studio-e2e-agents.mjs`.
await runSuite('Studio Agents end-to-end', 'ALL STUDIO AGENTS E2E TESTS PASSED', async ({ c, api }) => {
  const { ok, match, no, same } = c;
  const agent = (role, state, extra = {}) => ({
    key: role, role, taskId: null, runId: null, provider: 'claude', model: 'sonnet', effort: null,
    state, step: null, doing: 'Idle', stats: { tasks: 0, firstTryRate: null, costUsd: null }, ...extra,
  });
  // A card per live run or idle role, plain stats, transcript for running work.
  const body = { ok: true, notRecorded: 0, agents: [
    agent('frontend', 'working', { key: 'run-e2', taskId: 'e-2', doing: 'Title of e-2',
      stats: { tasks: 4, firstTryRate: 0.5, costUsd: 0.75 } }),
    agent('backend', 'idle', { stats: { tasks: 5, firstTryRate: 1, costUsd: null } }),
    agent('database', 'idle'),
  ] };
  const agentsHtml = await loadAgents(body);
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

  // The page renders without emojis or removed features.
  {
    const html = renderPage('agents', api);
    no(html, emoji, 'agents has no emojis');
    no(html, /Play Simulation|nav-pods|panel-canvas|Cockpit/, 'agents has no removed features');
  }

  // Vocabulary: no old words, no em dash, the raw id stays in data-agent.
  {
    const oldWords = ['Just finished', 'Ready', 'Blocked', 'Nothing ready', 'Abort'];
    const html = renderPage('agents', api);
    const text = html.replace(/<[^>]*>/g, ' ').replace(/Blocked after 3 failed checks/g, '');
    for (const w of oldWords) no(text, new RegExp('\\b' + w + '\\b'), `agents shows no "${w}"`);
    no(html, /—/, 'agents has no em dash');
    ok(agentsHtml.includes('data-agent="backend"'), 'data-agent keeps the raw id');
    console.log('✔ Agents vocabulary: no old words, no em dash, raw id kept');
  }
});
