import { runSuite, renderPage, emoji } from './helpers/studio-e2e-fixture.mjs';

// Run with `npx tsx tests/test-studio-e2e-tasks.mjs`.
await runSuite('Studio Tasks end-to-end', 'ALL STUDIO TASKS E2E TESTS PASSED', async ({ c, api }) => {
  const { ok, match, no, same } = c;
  // Active milestone only, lanes by state, notes on each card.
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
    match(html, />blocked</, 'stuck card');
    match(html, /data-act="tasks-open"/, 'a card opens the inspector');
    console.log('✔ Tasks: active milestone only, lanes by state, notes on each card');
  }

  // The page renders without emojis or removed features.
  {
    const html = renderPage('tasks', api);
    no(html, emoji, 'tasks has no emojis');
    no(html, /Play Simulation|nav-pods|panel-canvas|Cockpit/, 'tasks has no removed features');
  }

  // Vocabulary: no old words, plain agent names, no middle dot or em dash.
  {
    const oldWords = ['Just finished', 'Ready', 'Blocked', 'Nothing ready', 'Abort'];
    const html = renderPage('tasks', api);
    const text = html.replace(/<[^>]*>/g, ' ').replace(/Blocked after 3 failed checks/g, '');
    for (const w of oldWords) no(text, new RegExp('\\b' + w + '\\b'), `tasks shows no "${w}"`);
    match(html, /class="twho">[a-z]+</, 'role chip shows the role, with its model once one is recorded');
    no(html, /—/, 'tasks has no em dash');
    const tasksText = renderPage('tasks', api).replace(/<[^>]*>/g, ' ');
    match(tasksText, /\bbackend\b/, 'cards name the role as the canvas does');
    no(tasksText, /\b(Backend|Frontend|Database)\b/, 'no capitalised agent labels in cell text');
    console.log('✔ Tasks vocabulary: no old words, plain agent names, no middle dot or em dash');
  }
});
