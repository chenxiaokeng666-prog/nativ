import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { benchmarksCss } from '../src/server/studio-ui/pages/benchmarks/styles.ts';

// Run with `npx tsx tests/test-studio-canvas-benchmarks.mjs`.
console.log('--- Studio Benchmarks equals the canvas (Bento-Benchmarks) ---');

const measure = (id, value, target, last, verdict, checked = 17) =>
  ({ id, value, target, last, verdict, checked, needed: 5 });
const measures = [measure('firstTryRate', 0.88, 0.8, 0.81, 'On track'),
  measure('fixAttempts', 1.2, 1.5, 1.4, 'On track'), measure('minutesToVerified', 14, 12, 11, 'Worth a look'),
  measure('scopeViolations', 1, 0, 3, 'Worth a look')];
const trend = [0.6, 0.7, 0.88].map((rate, i) => ({ milestoneId: `m${28 + i}`, rate }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

async function renderAsync(data, by = 'model') {
  const ctx = createStudio();
  ctx.__data = data;
  run(ctx, `var pipe = { busy: {}, loaded: { benchmarks: true }, errors: {}, report: null };
    var api = function () { return Promise.resolve(__data); }; var num = String, fmtMs = String, fmtDate = String, clampPct = Number,
      humanize = String, detailValue = String, staleNote = function () { return ''; },
      progressBar = function () { return ''; }, postJson = api, toast = api; Studio.repaint = function () {};`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'benchmarks').script));
  const def = ctx.Studio.pages.benchmarks;
  def.actions['bsum-by']({ getAttribute: () => by });
  await settle();
  return def.render({});
}
const render = renderAsync;
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const base = { measures, rows: [], notRecorded: 28, trend, suggestion: null };

// Verdict cards come from the route, in the canvas words
const html = await render({ ...base, rows: [{ label: 'claude · claude-haiku-5-5', passed: 5, total: 5, rate: 1 }] });
const t = text(html);
for (const w of ['● On track', '88%', 'of tasks passed their check on the first try', 'target 80% · last milestone 81%',
  'target 1.5 or less · last milestone 1.4', '14 min', 'target 12 min · last milestone 11 min',
  'time an agent wrote outside its files', 'target 0 · last milestone 3', '● Worth a look']) {
  assert.ok(t.includes(w), w);
}
console.log('ok verdict cards');

// Missing history reads Not enough data with the count
const sparse = await render({ ...base, measures: [measure('firstTryRate', null, 0.8, null, 'Not enough data', 2)] });
assert.match(sparse, /data-fact="first-try">Not enough data</);
assert.ok(text(sparse).includes('2 of 5 checked tasks so far'));
assert.ok(text(sparse).includes('last milestone Not enough data'));
console.log('ok not enough data');

// One row per model, named with the helpers, no run ids
const three = await render({ ...base, rows: [
  { label: 'claude · claude-sonnet-5-5', passed: 1, total: 2, rate: 0.5 },
  { label: 'claude · claude-sonnet-5-5', passed: 2, total: 2, rate: 1 },
  { label: 'claude · claude-sonnet-5-5', passed: 1, total: 2, rate: 0.5 }] });
assert.equal((three.match(/class="bar-label"/g) || []).length, 2, 'one model row plus Not recorded');
assert.ok(text(three).includes('claude · sonnet-5-5') && text(three).includes('4 / 6'));
assert.ok(!/\bs:|\/a:|[0-9a-f]{12,}/.test(text(three)), 'no run or session id');
assert.ok(text(three).includes('Not recorded 28'));
console.log('ok one row per model');

// Trend is the SVG line with a dashed target; hidden suggestion
assert.ok(html.includes('<polyline') && html.includes('stroke-dasharray'));
assert.ok(!html.includes('Open model settings'), 'suggestion hidden');
const withSuggest = await render({ ...base, suggestion: 'Save about $18.40 a milestone.' });
assert.ok(withSuggest.includes('Open model settings'));
assert.ok((await render({ ...base, trend: [] })).includes('The trend starts after two finished milestones.'));
assert.match(html, /data-fact="milestone"/);
console.log('ok trend and suggestion');

// Speed tests folded at the bottom
assert.match(html, /<details class="ui-fold"><summary class="ui-fold-summary">Speed tests/);
assert.ok(html.indexOf('Speed tests') > html.indexOf('Open model settings') || html.indexOf('Speed tests') > html.indexOf('bench-grid'));
assert.ok(html.includes('data-act="bench-run"'));
console.log('ok speed tests folded');

// Two columns from 1599px down
assert.match(benchmarksCss, /max-width: 1599px\) \{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
assert.match(benchmarksCss, /\.bench-card \{ gap: 6px; padding: 16px; \}/);
assert.match(benchmarksCss, /border-radius: 16px/);
console.log('ok layout');

// Home shows the same first-try fact when it carries one
const home = fs.readFileSync('src/server/studio-ui/pages/home/bento.ts', 'utf8');
if (home.includes('data-fact="first-try"')) {
  assert.ok(home.includes('Studio.fmt.pct'), 'Home formats the first-try value as Benchmarks does');
}
console.log('ok first-try fact');
