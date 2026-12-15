// Review page styles, all scoped under #panel-review.
export const reviewCss = String.raw`#panel-review .rv-page { display: flex; flex-direction: column; gap: 18px; }
#panel-review .rv-head { display: block; }
#panel-review .rv-item { display: block; }
#panel-review .rv-head h1 { margin: 0; font-size: 26px; font-weight: 600; letter-spacing: -0.02em; line-height: normal; }
#panel-review .rv-sub { margin-top: 4px; font-size: 13px; color: var(--fg-3); line-height: normal; }
#panel-review .ui-btn-outline { background: transparent; font-weight: 400; }
#panel-review .ui-btn-primary { border: 0; }
#panel-review .rv-ghead .ui-btn-lg { font-weight: 600; }
#panel-review .rv-banner { display: flex; align-items: center; gap: 12px; padding: 12px 14px; font-size: 14px; background: var(--ok-soft); border: 1px solid var(--ok-line); border-radius: 12px; }
#panel-review .rv-banner-bold { color: var(--ok); font-weight: 600; }
#panel-review .rv-banner-sub { flex: 1; color: var(--fg-2); }
#panel-review .rv-group { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; overflow: hidden; }
#panel-review .rv-group-bad { border-color: var(--bad-line); }
#panel-review .rv-ghead { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--line); }
#panel-review .rv-gtext { flex: 1 1 260px; }
#panel-review .rv-gtext h2 { margin: 0; line-height: normal; font-size: 15px; font-weight: 600; }
#panel-review .rv-gsub { margin-top: 2px; line-height: normal; font-size: 12px; color: var(--fg-2); }
#panel-review .rv-ghead .ui-btn-lg { color: var(--ok); background: var(--ok-soft); border-color: var(--ok); }
#panel-review .rv-item.approved { opacity: .7; }
#panel-review .rv-row { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-bottom: 1px solid var(--surface-2); }
#panel-review .rv-wrap { flex-wrap: wrap; }
#panel-review .rv-grow { flex: 1 1 300px; }
#panel-review .rv-body { flex: 1; min-width: 0; }
#panel-review .rv-text { font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
#panel-review .rv-from { margin-top: 2px; line-height: normal; font-size: 12px; color: var(--fg-3); }
#panel-review .rv-state { font-size: 12px; color: var(--fg-3); white-space: nowrap; }
#panel-review .rv-state.ok { color: var(--ok); }
#panel-review .rv-tag { line-height: normal; font-size: 11px; font-weight: 600; border-radius: 6px; padding: 4px 8px; white-space: nowrap; }
#panel-review .rv-tag-lesson { background: var(--run-soft); color: var(--run); }
#panel-review .rv-tag-plan { background: var(--violet-soft); color: var(--violet); }
#panel-review .rv-tag-digest { background: var(--surface-2); color: var(--fg-2); }
#panel-review .rv-tag-bad { background: var(--bad-soft); color: var(--bad); }
#panel-review .rv-row > .ui-btn { min-height: 30px; }
#panel-review .rv-btns { display: flex; gap: 8px; }
#panel-review .rv-detail { padding: 0 16px 14px; font-size: 13px; color: var(--fg-2); }
#panel-review .rv-detail-line { margin-top: 4px; overflow-wrap: anywhere; }
#panel-review .rv-choices { display: flex; flex-wrap: wrap; gap: 8px; padding: 0 16px 14px; }
#panel-review .rv-reason { flex: 1 1 240px; min-height: 40px; padding: 0 12px; font: inherit; color: var(--fg); background: var(--surface-2); border: 1px solid var(--line-2); border-radius: 8px; }
#panel-review .rv-empty { padding: 14px 16px; font-size: 14px; color: var(--fg-2); }
#panel-review .rk-row { align-items: flex-start; }
#panel-review .rk-tag { min-width: 76px; text-align: center; }
#panel-review .rk-high { background: var(--bad-soft); color: var(--bad); }
#panel-review .rk-medium { background: var(--warn-soft); color: var(--warn); }
#panel-review .rk-low { background: var(--surface-2); color: var(--fg-2); }
#panel-review .rk-path { font-family: var(--mono); font-size: 13px; }
#panel-review .rk-lines { margin-left: 6px; font-size: 12px; white-space: nowrap; }
#panel-review .rk-add { color: var(--ok); }
#panel-review .rk-del { color: var(--bad); }
#panel-review .rk-why { margin: 6px 0 0; padding: 0; list-style: none; font-size: 12px; color: var(--fg-2); }
#panel-review .rk-why li { margin-top: 2px; overflow-wrap: anywhere; }
#panel-review .rk-pts { display: inline-block; min-width: 26px; color: var(--fg-3); font-variant-numeric: tabular-nums; }
#panel-review .rk-more { margin-top: 4px; padding: 0; font: inherit; font-size: 12px; color: var(--run); background: none; border: 0; cursor: pointer; }
#panel-review .rk-more:focus-visible { outline: 2px solid var(--run); outline-offset: 2px; }
#panel-review .rk-foot { padding: 10px 16px; }
#panel-review .skel { height: 12px; margin: 8px 0; border-radius: 4px; background: var(--line); }
`;
