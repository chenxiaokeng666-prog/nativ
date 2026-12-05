// Surface for the shared charts, built with the real renderers.
import { createStudio, run } from '../../helpers/studio-harness.mjs';

const ctx = createStudio();
const chart = (name, p) => {
  ctx.__arg = p;
  return run(ctx, `Studio.tiles.${name}(__arg)`);
};
const body = (parts) => `<div class="bento-grid"><section class="tile">${parts.join('')}</section></div>`;
const days = ['Mon', 'Tue', 'Wed', 'Thu'].map((name, i) => ({ name, value: i === 1 ? null : i + 1 }));
const mix = [{ label: 'a', value: 3 }, { label: 'b', value: 2 }, { label: 'c', value: 1 }, { label: 'd', value: 1 }];
const points = [{ label: 'm1', value: 60 }, { label: 'm2', value: 70 }, { label: 'm3', value: 88 }];
const rows = [{ label: 'Opus', value: 5, pct: 50, text: '5' }, { label: 'None', value: null, pct: null, tone: 'ok' },
  { label: 'Low', value: 1, pct: 10, tone: 'warn' }];

export const states = [
  { name: 'ready', html: body([
    chart('sparkline', { values: [1, 3, 2, 5], label: 's' }),
    chart('dayBars', { days, label: 'd' }),
    chart('segments', { parts: [{ count: 3, kind: 'done', label: 'done' },
      { count: 2, kind: 'run', label: 'running' }, { count: 4, kind: 'wait', label: 'waiting' }] }),
    chart('mixBar', { parts: mix }),
    chart('trend', { points, target: 80, label: 't' }),
    chart('barRows', { rows }),
  ]) },
  { name: 'loading', html: body([chart('sparkline', { values: [] })]) },
  { name: 'empty', html: body([chart('mixBar', { parts: [] }), chart('trend', { points: [] }),
    chart('barRows', { rows: [] })]) },
  { name: 'error', html: body([chart('dayBars', { days: [{ name: 'Mon', value: null }], label: 'd' })]) },
];
