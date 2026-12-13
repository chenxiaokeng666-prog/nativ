// Benchmarks view styles.
export const benchmarksCss = String.raw`/* Benchmarks */
#panel-benchmarks .bench { display: flex; flex-direction: column; gap: 18px; }
#panel-benchmarks .ui-head { align-items: center; gap: 12px; }
#panel-benchmarks .ui-head-text { flex: 1 1 300px; }
#panel-benchmarks .ui-head-title, #panel-benchmarks .ui-head-sub { line-height: normal; }
#panel-benchmarks .ui-pills { gap: 6px; }
#panel-benchmarks .ui-pill { padding: 0 14px; font-weight: 600; }
#panel-benchmarks .ui-pill[aria-pressed="true"] { border: 1px solid var(--accent); }
#panel-benchmarks .bench-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-flow: dense; gap: 14px; }
#panel-benchmarks .bench-card, #panel-benchmarks .bench-tile { display: flex; flex-direction: column; background: var(--surface); border: 1px solid var(--line); border-radius: 16px; }
#panel-benchmarks .bench-card { gap: 6px; padding: 16px; }
#panel-benchmarks .bench-tile { gap: 14px; padding: 18px; }
#panel-benchmarks .bench-span2 { grid-column: span 2; }
#panel-benchmarks .bench-trend { gap: 10px; }
#panel-benchmarks .bench-full { grid-column: 1 / -1; }
#panel-benchmarks .bench-verdict, #panel-benchmarks .bench-sofar, #panel-benchmarks .bench-target, #panel-benchmarks .bench-note, #panel-benchmarks .bench-h, #panel-benchmarks .bar-row { line-height: normal; }
#panel-benchmarks .bench-suggest .ui-btn-primary { border: 0; }
#panel-benchmarks .bench-verdict { font-size: 12px; font-weight: 600; }
#panel-benchmarks .bench-value { font-size: 32px; font-weight: 600; letter-spacing: -0.02em; line-height: normal; }
#panel-benchmarks .bench-value-empty { font-size: 20px; }
#panel-benchmarks .bench-sofar, #panel-benchmarks .bench-target, #panel-benchmarks .bench-note { font-size: 12px; color: var(--fg-3); }
#panel-benchmarks .bench-label { font-size: 13px; color: var(--fg-2); line-height: 1.4; }
#panel-benchmarks .bench-h { margin: 0; font-size: 14px; font-weight: 600; }
#panel-benchmarks .bar-row-muted { color: var(--fg-3); }
#panel-benchmarks .bar-row-muted .bar-label, #panel-benchmarks .bar-row-muted .bar-value, #panel-benchmarks .bar-row-none .bar-label, #panel-benchmarks .bar-row-none .bar-value { color: var(--fg-3); }
#panel-benchmarks .bar-row-none { grid-template-columns: 170px minmax(0, 1fr); }
#panel-benchmarks .bar-row-none .bar-value { text-align: left; }
#panel-benchmarks .bar-fill-muted { width: 0; }
#panel-benchmarks .bench-suggest { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 18px; }
#panel-benchmarks .bench-suggest-text { flex: 1 1 320px; }
#panel-benchmarks .bench-suggest-text p { margin: 6px 0 0; font-size: 14px; line-height: 1.5; color: var(--fg-2); }
#panel-benchmarks .bench-error { color: var(--bad); margin: 0; }
@media (max-width: 1599px) { #panel-benchmarks .bench-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 720px) { #panel-benchmarks .bench-grid { grid-template-columns: minmax(0, 1fr); } #panel-benchmarks .bench-span2 { grid-column: auto; } }
.hero { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 20px 32px; padding: 22px 0; margin-bottom: 0; background: none; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; box-shadow: none; transition: opacity .2s; }
.hero.is-running { opacity: .6; }
.hero-title { margin: 0; font-size: 14px; font-weight: 600; color: var(--muted); }
.not-run { margin: 0; padding: 12px 0; font-size: 13px; }
.scenario .progress { height: 4px; }
.hero-value { display: flex; align-items: center; gap: 10px; margin: 6px 0; font-size: 40px; font-weight: 650; letter-spacing: -0.03em; line-height: 1.1; font-variant-numeric: tabular-nums; }
.hero-value .badge { font-size: 12px; letter-spacing: 0; }
.hero-meta { margin: 0; font-size: 13.5px; color: var(--muted); }
.hero-stats { display: grid; grid-template-columns: repeat(4, minmax(96px, auto)); gap: 4px 28px; margin: 0; }
.hero-stats dt { font-size: 12.5px; color: var(--muted); }
.hero-stats dd { margin: 0; font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.scenario-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0; }
.scenario { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 12px 0; background: none; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; box-shadow: none; transition: background .15s; }
.scenario:hover { background: var(--surface-2); }
.scenario.is-idle { color: var(--fg-3); }
.scenario-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.scenario-head h3 { margin: 0; font-size: 14.5px; font-weight: 600; }
.scenario-sub { margin: -6px 0 0; font-size: 13px; color: var(--muted); }
.scenario p { margin: 0; font-size: 13.5px; line-height: 1.5; }
.metrics { display: inline-flex; font-variant-numeric: tabular-nums; }
.metrics > * { padding: 0 16px; border-left: 1px solid var(--line); }
.metrics > :first-child { padding-left: 0; border-left: 0; }
.metric-v { display: block; font-size: 17px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.metric-l { display: block; font-size: 12px; color: var(--muted); }
.details { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 12px; margin: 0; padding-top: 10px; font-size: 12.5px; border-top: 1px solid var(--border); }
.details dt { color: var(--muted); }
.details dd { margin: 0; text-align: right; font-family: var(--mono); font-size: 12px; overflow-wrap: anywhere; }
.details .wide { grid-column: 1 / -1; }
.details dd.wide { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 4px; text-align: left; }
.details dd.wide .chip { font-size: 11px; }
.scenario-errors { margin: 0; padding: 8px 10px 8px 26px; font-size: 12.5px; color: var(--danger); background: var(--danger-bg); border: 1px solid var(--danger-line); border-radius: var(--r-control); }

`;
