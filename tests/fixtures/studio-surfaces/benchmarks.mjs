// Surface for the Benchmarks page: ready, loading, empty (too little data) and error.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const measure = (id, value, target, last, verdict) => ({ id, value, target, last, verdict, checked: 2, needed: 5 });
const ready = {
  measures: [measure('firstTryRate', 0.88, 0.8, 0.81, 'On track'), measure('fixAttempts', 1.2, 1.5, 1.4, 'On track'),
    measure('minutesToVerified', 14, 12, 11, 'Worth a look'), measure('scopeViolations', 1, 0, 3, 'Worth a look')],
  rows: [{ label: 'claude · claude-haiku-5-5', passed: 5, total: 5, rate: 1 },
    { label: 'openai · gpt-5', passed: 0, total: 0, rate: null }],
  notRecorded: 28,
  trend: [0.6, 0.7, 0.88].map((rate, i) => ({ milestoneId: `m${28 + i}`, rate })),
  suggestion: 'Routing simple tasks to haiku would save about $18.40 a milestone.'
};
const sparse = {
  measures: ready.measures.map((m) => ({ ...m, value: null, last: null, verdict: 'Not enough data' })),
  rows: [], notRecorded: 0, trend: [], suggestion: null
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

async function page(data, error, report) {
  const ctx = createStudio();
  ctx.__data = data;
  ctx.__error = error;
  ctx.__report = report;
  run(ctx, `var pipe = { busy: {}, loaded: { benchmarks: true }, errors: {}, report: __report };
    var api = function () {
      return __error ? Promise.reject(new Error(__error)) : data_answer();
    };
    function data_answer() { return __data ? Promise.resolve(__data) : new Promise(function () {}); }
    var num = String, fmtMs = String, fmtDate = String, clampPct = Number, humanize = String,
      detailValue = String, staleNote = function () { return ''; }, progressBar = function () { return ''; };
    var postJson = api, toast = function () {}; Studio.repaint = function () {};`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'benchmarks').script));
  const def = ctx.Studio.pages.benchmarks;
  def.onShow();
  await settle();
  return `<div class="panel" id="panel-benchmarks">${def.render({})}</div>`;
}

export const states = [
  { name: 'ready', html: await page(ready, '', null) },
  { name: 'loading', html: await page(null, '', null) },
  { name: 'empty', html: await page(sparse, '', null) },
  { name: 'error', html: await page(null, 'Server unreachable', null) }
];

export const wrapper = '{{content}}';
export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' }
];
