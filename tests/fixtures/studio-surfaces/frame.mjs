// Surface for the page frame: sidebar, main with its banners, and the right panel.
import { renderStudioHtml } from '../../../src/server/studio-ui.ts';

const page = renderStudioHtml({ version: '1.0.0', projectName: 'p' });
const start = page.indexOf('<div class="app-root">');
const end = page.indexOf('<div class="scrim"');
const frame = page.slice(start, end);

export const states = [{ name: 'frame', html: frame }];

export const wrapper = '{{content}}';

// Classes a script reads or that need no style. Each needs a reason.
export const hooks = [];
