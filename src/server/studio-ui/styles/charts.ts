// Shared charts: sparkline, day bars, segments, stacked mix and trend line.
export const chartsCss = String.raw`/* Shared charts (sizes from the approved design) */
.chart-spark, .chart-bars, .chart-trend { display: block; }
.chart-spark { margin-top: auto; }
.chart-note { font-size: 12px; color: var(--fg-2); }
.chart-note.chart-empty { color: var(--fg-3); }
.chart-note.chart-high, .chart-note.chart-words { color: var(--fg-2); }
.chart-note.chart-unknown { color: var(--fg-3); }
.chart-barrows { display: flex; flex-direction: column; gap: 14px; }
.bar-row { display: grid; grid-template-columns: 170px minmax(0, 1fr) 70px; gap: 12px; align-items: center; }
.bar-row .bar-label, .bar-row .bar-value { font-size: 13px; color: var(--fg); }
.bar-row .bar-value { text-align: right; }
.bar-row .bar-track { height: 12px; border-radius: 99px; background: var(--surface-2); overflow: hidden; }
.bar-row .bar-fill { height: 12px; border-radius: 99px; background: var(--run); }
.bar-row .bar-tone-ok { background: var(--ok); }
.bar-row .bar-tone-warn { background: var(--warn); }
.bar-row .bar-tone-run { background: var(--run); }
.chart-segments { display: flex; gap: 4px; }
.chart-segments .seg { height: 8px; border-radius: 99px; }
.chart-segments .seg-done { background: var(--ok); }
.chart-segments .seg-run { background: var(--run); }
.chart-segments .seg-wait { background: var(--line-2); }
.chart-mix { display: flex; gap: 2px; height: 14px; border-radius: 99px; overflow: hidden; }
.chart-mix .mix-seg { height: 14px; }
.mix-1 { background: var(--run); }
.mix-2 { background: var(--ok); }
.mix-3 { background: var(--warn); }
.mix-4 { background: var(--line-2); }
.chart-legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 10px 0 0; padding: 0; list-style: none; }
.chart-legend li { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--fg-2); }
.chart-legend .mix-dot { line-height: 1; }
.chart-legend .mix-1 { background: none; color: var(--run); }
.chart-legend .mix-2 { background: none; color: var(--ok); }
.chart-legend .mix-3 { background: none; color: var(--warn); }
.chart-legend .mix-4 { background: none; color: var(--line-2); }
`;
