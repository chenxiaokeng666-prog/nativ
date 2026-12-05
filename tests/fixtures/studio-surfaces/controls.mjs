// Surface for the shared controls, built with the real renderers.
import { createStudio, run } from '../../helpers/studio-harness.mjs';

const ctx = createStudio();
const ui = (name, ...args) => {
  ctx.__args = args;
  return run(ctx, `Studio.ui.${name}.apply(null, __args)`);
};
const items = [{ id: 'a', label: 'All', count: 3 }, { id: 'b', label: 'Idle' }];
const tones = ['ok', 'run', 'warn', 'bad', 'idle'].map((t) => ui('stateDot', t, t)).join('');

export const states = [
  { name: 'ready', html: [
    ui('pageHeader', { context: 'Project', title: 'Agents', sub: 'Six', actions: [
      ui('button', { text: 'Go', variant: 'primary', size: 'lg', icon: '<svg></svg>' }),
      ui('button', { text: 'No', size: 'lg' })] }),
    ui('button', { text: 'Card', variant: 'primary' }), ui('button', { text: 'Off', disabled: true }),
    ui('pills', items, 'a'), ui('segmented', items, 'b', 'View'), tones,
    ui('fold', { title: 'More', body: '<p>x</p>', open: true }),
    ui('statRow', [{ label: 'a', value: 1 }]),
  ].join('') },
];

export const wrapper = '<main class="page" id="main"><section class="page-view" id="panel-home">'
  + '{{content}}</section></main>';
export const hooks = [];
