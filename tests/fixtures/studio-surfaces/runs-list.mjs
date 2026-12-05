// Surface for the run list in Transcripts: ready, loading (skeleton rows), empty and error.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const now = Date.parse('2026-09-30T12:00:00.000Z');
const at = new Date(now - 12000).toISOString();
const lane = (o) => ({
  id: 'l', label: 'worker', kind: 'subagent', role: 'worker', model: 'sonnet', status: 'active', elapsedMs: 252000,
  task: { id: 'task-241', title: 'Build the page' }, last: { at, text: 'Edit a.ts +4 -1' },
  files: { count: 1, top: [{ path: 'a.ts', added: 4, removed: 1 }] }, tokens: { total: 1200 }, runId: null, ...o
});
const lanes = [lane({ id: 'a' }), lane({ id: 'b', kind: 'runner', status: 'failed', runId: 'r1' }),
  lane({ id: 'c', role: 'pm', kind: 'main', status: 'idle', task: null, tokens: null })];
const events = [{ at, kind: 'tool', src: 'hook', cursor: 'f:1', lane: { id: 'a', role: 'worker' },
  task: { id: 'task-241' }, data: { name: 'Edit', path: 'a.ts', added: 4, removed: 1 } }];

async function page({ body, fail, skip }) {
  const ctx = createStudio({ now });
  ctx.__body = body;
  ctx.__fail = fail || false;
  run(ctx, `var pipe = { runs: [], session: { human: true }, errors: {}, loaded: { runs: true } };
    Studio.repaint = function () {}; Studio.go = function () {}; var toast = function () {};
    Studio.hasKey = function () { return true; }; var openConsole = function () {};
    var api = function () { return __fail ? Promise.reject(new Error('Server unreachable'))
      : Promise.resolve(__body); };`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'transcripts').script));
  const def = ctx.Studio.pages.transcripts;
  ctx.Studio.openRunList();
  if (!skip) {
    def.onShow();
    await new Promise((r) => setTimeout(r, 0));
  }
  return `<div class="panel" id="panel-transcripts">${def.render({})}</div>`;
}

export const states = [
  { name: 'ready', html: await page({ body: { lanes, events } }) },
  { name: 'loading', html: await page({ body: { lanes, events }, skip: true }) },
  { name: 'empty', html: await page({ body: { lanes: [], events: [] } }) },
  { name: 'error', html: await page({ fail: true }) }
];

export const wrapper = '{{content}}';

export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' }
];
