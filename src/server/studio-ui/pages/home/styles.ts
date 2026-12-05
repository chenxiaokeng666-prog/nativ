// Home page styles, all scoped under #panel-home. Ink: flat sections, one raised decision surface.
export const homeCss = String.raw`#panel-home .home { display: flex; flex-direction: column; }
#panel-home .page-head h1 { font-size: 22px; font-weight: 600; margin: 0 0 12px; letter-spacing: -.01em; }
#panel-home .home-sec { border-top: 1px solid var(--line); padding: 12px 0; min-width: 0; }
#panel-home .sec-head { display: flex; align-items: center; gap: 8px; min-height: 28px; }
#panel-home .sec-head h2 { font-size: 13px; font-weight: 600; margin: 0; color: var(--fg-2); }
#panel-home .sec-head .right { margin-left: auto; font-size: 12px; color: var(--fg-3); }
#panel-home .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
#panel-home .row { display: flex; align-items: center; gap: 12px; min-height: 36px; }
#panel-home .row .id { width: 72px; flex: none; color: var(--fg-2); font-size: 12px; }
#panel-home .row .t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#panel-home .link { background: none; border: 0; padding: 0; text-align: left; color: var(--fg); cursor: pointer; font: inherit; }
#panel-home .agent { width: 96px; flex: none; color: var(--fg-2); font-size: 12.5px; }
#panel-home .state { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; }
#panel-home .timer { width: 64px; text-align: right; font-size: 12px; }
#panel-home .sub-row .log { flex: 1; min-width: 0; font-size: 12px; color: var(--fg-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#panel-home .wait { color: var(--fg-3); font-size: 12.5px; }
#panel-home .calm { color: var(--fg-2); justify-content: space-between; }
#panel-home .progress { height: 4px; border-bottom: 1px solid var(--line); }
#panel-home .progress i { display: block; height: 4px; background: var(--fg); border-radius: 2px; }
#panel-home .act-row .when { width: 72px; flex: none; font-size: 12px; color: var(--fg-3); }
#panel-home .skel-row .skel { height: 12px; width: 100%; border-radius: 6px; background: var(--surface-2); }
#panel-home .home { gap: 18px; }
#panel-home .ui-head { align-items: center; gap: 16px; }
#panel-home .ui-head-text { flex: 1 1 300px; }
#panel-home .ui-head-context { font-size: 13px; margin-bottom: 0; line-height: normal; }
#panel-home .ui-head-title { margin-top: 4px; line-height: normal; }
#panel-home .ui-btn-outline { font-weight: 400; }
#panel-home .ui-btn-primary { border: 0; }
#panel-home .agent-row .chip { color: var(--fg-2); background: none; }
#panel-home .ui-head-actions { position: relative; }
#panel-home .tile { line-height: normal; display: flex; flex-direction: column; gap: 10px; position: relative; }
#panel-home .tile h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--fg); }
#panel-home .home-needs { align-self: center; font-size: 13px; color: var(--warn); font-family: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
#panel-home .bento-grid.compact { gap: 10px; }
#panel-home .bento-grid.compact .tile { padding: 14px; }
#panel-home .bento-grid.compact .agent-row { padding: 8px; }
#panel-home .tile-link { position: absolute; top: 18px; right: 18px; font-size: 12px; color: var(--fg-2); text-decoration: none; }
#panel-home .tile-list { display: flex; flex-direction: column; gap: 12px; overflow-y: auto; }
#panel-home .tile .stat-value { font-size: 40px; letter-spacing: -.03em; }
#panel-home .stat-delta { font-size: 12px; }
#panel-home .stat-delta.delta-ok { color: var(--ok); }
#panel-home .stat-delta.delta-warn { color: var(--warn); }
#panel-home .tile .chart-spark { margin-top: auto; }
#panel-home .tile .ring-note { margin-top: 0; }
#panel-home .tile[data-tile="first"] { gap: 6px; }
#panel-home .tile[data-tile="mix"], #panel-home .tile[data-tile="agents"] { gap: 12px; }
#panel-home .tile .chart-legend { margin-top: 0; gap: 6px 18px; }
@media (max-width: 1024px) {
  #panel-home .agent { display: none; }
}
`;
