// Scorecard page styles, scoped under #panel-scorecard. Ink look: 1px dividers, no cards.
export const scorecardCss = String.raw`#panel-scorecard .page-head h1 { font-size: 22px; font-weight: 600; margin: 0; letter-spacing: -.01em; }
#panel-scorecard .page-head p { margin: 4px 0 0; color: var(--fg-2); }
#panel-scorecard .sc-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 16px 0 0; }
#panel-scorecard .sc-chip { height: 30px; padding: 0 12px; border: 1px solid var(--line); border-radius: 7px; background: var(--surface); color: var(--fg-2); font: inherit; cursor: pointer; }
#panel-scorecard .sc-chip[aria-pressed="true"] { color: var(--fg); border-color: var(--line-2); background: var(--surface-2); }
#panel-scorecard .sc-date { height: 30px; border: 1px solid var(--line); border-radius: 7px; background: var(--surface); padding: 0 8px; color: var(--fg); font: inherit; }
#panel-scorecard .sc-table { margin-top: 16px; overflow-x: auto; }
#panel-scorecard table { width: 100%; border-collapse: collapse; }
#panel-scorecard th { text-align: left; font-weight: 500; font-size: 12px; color: var(--fg-3); height: 36px; padding: 0 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
#panel-scorecard td { height: 36px; padding: 0 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
#panel-scorecard .r { text-align: right; }
#panel-scorecard .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
#panel-scorecard .sc-group { padding: 0; border: 0; background: none; color: var(--fg); font: inherit; cursor: pointer; text-align: left; }
#panel-scorecard .sc-group:hover { text-decoration: underline; }
#panel-scorecard .sc-few { margin-left: 8px; padding: 1px 6px; border: 1px solid var(--line); border-radius: 6px; font-size: 11px; color: var(--fg-3); }
#panel-scorecard .sc-rows { margin: 20px 0 0; display: flex; flex-direction: column; gap: 6px; }
#panel-scorecard .sc-rows h2 { margin: 10px 0 2px; font-size: 14px; font-weight: 600; }
#panel-scorecard .sc-rows p { margin: 0; color: var(--fg-2); }
#panel-scorecard .sc-empty { margin: 24px 0; color: var(--fg-3); }
#panel-scorecard .sc-error { margin: 24px 0; display: flex; align-items: center; gap: 12px; color: var(--danger); }
#panel-scorecard .sc-drawer .sc-list { display: flex; flex-direction: column; gap: 6px; }
#panel-scorecard .sc-drawer .sc-attempt { display: grid; grid-template-columns: 1fr auto auto; gap: 10px; font-size: 13px; }
#panel-scorecard .sc-drawer .sc-pass { color: var(--success); }
#panel-scorecard .sc-drawer .sc-fail { color: var(--danger); }
`;
