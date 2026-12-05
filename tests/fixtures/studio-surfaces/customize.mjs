// Surface for Customize: ready, loading (before the layout arrives), empty (no tiles) and error.
import vm from 'node:vm';
import { createStudio } from '../../helpers/studio-harness.mjs';
import { wrapPage } from '../../../src/server/studio-ui/shell/pure.ts';
import { prefsScript } from '../../../src/server/studio-ui/shell/prefs.ts';
import { customizePage } from '../../../src/server/studio-ui/pages/customize/index.ts';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const shell = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
export const css = [...shell.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

async function page(answer, human = true) {
  const ctx = createStudio();
  ctx.pipe = { session: { human }, status: { projectName: 'p' }, worktrees: [] };
  ctx.mainWorktree = () => ({ branch: 'dev', path: '/work/p' });
  ctx.localStorage = { getItem: () => null, setItem: () => {} };
  ctx.document = { documentElement: { setAttribute() {}, removeAttribute() {} },
    getElementById: () => ({ getAttribute: (k) => (k === 'data-version' ? '1.0.0' : 'p') }),
    addEventListener() {} };
  ctx.toast = () => {};
  ctx.api = () => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer));
  vm.runInContext('Studio.onPaint = function () {}; Studio.repaint = function () {};'
    + 'Studio.theme = function () { return "system"; };', ctx);
  vm.runInContext(prefsScript, ctx);
  vm.runInContext(wrapPage(customizePage.script), ctx);
  const def = ctx.Studio.pages.customize;
  const before = def.render();
  def.onShow();
  await new Promise((r) => setTimeout(r, 0));
  return { before, html: def.render() };
}
const wrap = (html) => `<div class="panel" id="panel-customize">${html}</div>`;
const layout = (tiles) => ({ ok: true, tiles, density: 'comfortable' });

const ready = await page(layout(['agents', 'usage', 'feed']));
const none = await page(layout([]));
const bad = await page(new Error('Server unreachable'));

export const states = [
  { name: 'ready', html: wrap(ready.html) },
  { name: 'loading', html: wrap(ready.before) },
  { name: 'empty', html: wrap(none.html) },
  { name: 'error', html: wrap(bad.html) }
];

export const wrapper = '<main class="page" id="main"><section class="page-view">{{content}}</section></main>';

export const hooks = [];
