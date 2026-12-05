import {
  runSuite, renderPage, withActions, emoji, m2Tasks, MIN,
} from './helpers/studio-e2e-fixture.mjs';

// Run with `npx tsx tests/test-studio-e2e-flow.mjs`.
await runSuite('Studio Flow end-to-end', 'ALL STUDIO FLOW E2E TESTS PASSED', async ({ c, api }) => {
  const { ok, match, no, same, eq } = c;
  // One milestone, no cross-milestone link, implied links hidden, timeline gap and untimed.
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

  // The page renders without emojis or removed features.
  {
    const html = renderPage('flow', api);
    no(html, emoji, 'flow has no emojis');
    no(html, /Play Simulation|nav-pods|panel-canvas|Cockpit/, 'flow has no removed features');
  }

  // Vocabulary: no old words, no middle dot or em dash.
  {
    const oldWords = ['Just finished', 'Ready', 'Blocked', 'Nothing ready', 'Abort'];
    const html = renderPage('flow', api);
    const text = html.replace(/<[^>]*>/g, ' ').replace(/Blocked after 3 failed checks/g, '');
    for (const w of oldWords) no(text, new RegExp('\\b' + w + '\\b'), `flow shows no "${w}"`);
    no(html, / · /, 'flow has no middle dot separator');
    no(html, /—/, 'flow has no em dash');
    console.log('✔ Flow vocabulary: no old words, no middle dot or em dash');
  }
});
