import { runSuite, renderPage, emoji } from './helpers/studio-e2e-fixture.mjs';

const between = (c, html, from, to) => {
  const a = html.indexOf(from);
  c.ok(a >= 0, `found ${from}`);
  const b = html.indexOf(to, a + from.length);
  return html.slice(a, b < 0 ? undefined : b);
};

// Run with `npx tsx tests/test-studio-e2e-home.mjs`.
await runSuite('Studio Home end-to-end', 'ALL STUDIO HOME E2E TESTS PASSED', async ({ c, api }) => {
  const { match, no } = c;
  // Mission Control tiles for the active milestone, and the next milestone when one is done.
  {
    const html = renderPage('home', api);
    match(html, /<h1 class="ui-head-title">Mission Control<\/h1>/);
    match(html, /Milestone m2 · Build: the engine · 7 of 12 tasks done/, 'context line above the title');
    for (const tile of ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed']) {
      match(html, new RegExp(`data-tile="${tile}"`), `${tile} tile`);
    }
    const ms = between(c, html, 'data-tile="milestone"', '</section>');
    match(ms, /m2/, 'milestone tile names the active milestone');
    match(ms, /7 done . 1 running . 4 waiting/, 'counts of done, running and waiting');
    match(ms, /58%/, 'percent of the milestone');
    match(ms, /data-fact="milestone"/, 'milestone fact');
    const calm = JSON.parse(JSON.stringify(api));
    for (const t of calm.milestones[1].tasks) t.status = 'completed';
    const calmMs = between(c, renderPage('home', calm), 'data-tile="milestone"', '</section>');
    match(calmMs, /Milestone m3/, 'tile moves on to the next milestone');
    match(calmMs, /0 done . 0 running . 1 waiting/);
    console.log('✔ Home: Mission Control tiles and milestone progress');
  }

  // The page renders without emojis or removed features.
  {
    const html = renderPage('home', api);
    no(html, emoji, 'home has no emojis');
    no(html, /Play Simulation|nav-pods|panel-canvas|Cockpit/, 'home has no removed features');
  }

  // Vocabulary: no old words, no em dash.
  {
    const oldWords = ['Just finished', 'Ready', 'Blocked', 'Nothing ready', 'Abort'];
    const html = renderPage('home', api);
    const text = html.replace(/<[^>]*>/g, ' ').replace(/Blocked after 3 failed checks/g, '');
    for (const w of oldWords) no(text, new RegExp('\\b' + w + '\\b'), `home shows no "${w}"`);
    no(html, /—/, 'home has no em dash');
    console.log('✔ Home vocabulary: no old words, no em dash');
  }
});
