// Surface for the sidebar: brand row, flat list with counts, Ctrl K hint and Customize home.
import { createStudio, run } from '../../helpers/studio-harness.mjs';
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const page = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
// The guard reads only the first style block, so the sidebar CSS is joined here.
export const css = [...page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const ctx = createStudio();
const brand = page.slice(page.indexOf('<button type="button" class="brand"'), page.indexOf('<div id="side-nav">'));
const side = (env) => {
  ctx.__env = env;
  const nav = run(ctx, 'Studio.sidebarHtml(__env)');
  return `<aside class="side bento-side">${brand}<div id="side-nav">${nav}</div></aside>`;
};

export const states = [
  { name: 'idle', html: side({ model: null, view: 'home', liveCount: 0 }) },
  { name: 'busy', html: side({ model: { reviewUnread: 3 }, view: 'agents', liveCount: 2 }) }
];

export const wrapper = '{{content}}';

// Classes a script reads or that need no style. Each needs a reason.
export const hooks = [];
