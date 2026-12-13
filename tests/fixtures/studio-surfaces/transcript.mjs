// Surface for the Transcript page: ready, loading (the skeleton), empty (no run) and error.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { pages } from '../../../src/server/studio-ui/pages/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const html = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const T = '2026-10-04T15:02:00Z';
const ev = (seq, step, kind, rest) => ({ v: 2, seq, at: T, step, kind, ...rest });
export const events = [
  ev(1, 0, 'brief', { text: 'Build the page', engine: 'claude-cli', model: 'sonnet-5-5', effort: 'medium' }),
  ev(2, 1, 'say', { text: 'Reading first.' }),
  ev(3, 2, 'tool', { tool: 'Read', target: 'a.ts', result: '212 lines', ok: true }),
  ev(4, 3, 'edit', { path: 'a.ts', added: 1, removed: 1, diff: '  keep\n- old\n+ new' }),
  ev(5, 6, 'owner', { text: 'Keep it small.', deliveredStep: 6 }),
  ev(6, 7, 'check', { command: 'npm test', attempt: 1, pass: true, summary: '14 tests', raw: 'ok' })
];

export async function page(options) {
  const ctx = createStudio();
  ctx.__events = options.events || [];
  ctx.__fail = options.fail || false;
  ctx.__runs = options.runs || [];
  ctx.api = () => (ctx.__fail ? Promise.reject(new Error('Server unreachable'))
    : Promise.resolve({ ok: true, events: ctx.__events }));
  run(ctx, `var pipe = { runs: __runs, session: { human: true }, errors: {}, loaded: { runs: true, session: true } };
    var fetchPipeline = function () {}; Studio.repaint = function () {}; var toast = function () {};
    Studio.hasKey = function () { return true; }; Studio.go = function () {}; var api = this.api;`);
  run(ctx, wrapPage(pages.find((p) => p.id === 'transcripts').script));
  const def = ctx.Studio.pages.transcripts;
  def.render({});
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return `<div class="panel" id="panel-transcripts">${def.render({})}</div>`;
}

const live = [{ runId: 'run-1', taskId: 'task-241', status: 'running', startedAt: T }];
const shell = createStudio();

export const states = [
  { name: 'ready', html: await page({ runs: live, events }) },
  { name: 'loading', html: `<div class="panel" id="panel-transcripts">${run(shell, 'Studio.ui.skeleton()')}</div>` },
  { name: 'empty', html: await page({}) },
  { name: 'error', html: await page({ runs: live, fail: true }) }
];

export const wrapper = '{{content}}';

export const hooks = [
  { class: 'skel-head', reason: 'Wrapper of the shell skeleton; only its children carry rules.' }
];
