// Shared charts: sparkline, day bars, segments, stacked mix and trend line.
export const chartsCss = String.raw`/* Shared charts (sizes from the approved design) */
.chart-spark, .chart-bars, .chart-trend { display: block; }
.chart-spark { margin-top: auto; }
.chart-note { font-size: 12px; color: var(--fg-2); }
.chart-note.chart-empty { color: var(--fg-3); }
.chart-note.chart-high, .chart-note.chart-words { color: var(--fg-2); }
.chart-note.chart-unknown { color: var(--fg-3); }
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
.chart-legend .mix-dot { width: 8px; height: 8px; border-radius: 99px; }
`;
