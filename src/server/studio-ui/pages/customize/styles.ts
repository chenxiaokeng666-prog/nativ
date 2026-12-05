// Customize page styles, scoped under #panel-customize, plus the rule that hides the right panel.
export const customizeCss = String.raw`
html[data-right-panel="off"] #bento-right-panel { display: none; }
html[data-right-panel="off"] .bento-app { grid-template-columns: var(--bento-side-w) minmax(0, 1fr); }
@media (max-width: 720px) {
  html[data-right-panel="off"] .bento-app { grid-template-columns: minmax(0, 1fr); }
}
#panel-customize .cz { display: flex; flex-direction: column; gap: 18px; line-height: normal; }
#panel-customize .cz h1 { font-size: 26px; font-weight: 600; letter-spacing: -0.02em; margin: 0; }
#panel-customize .cz-sub { font-size: 13px; color: var(--fg-3); margin-top: 4px; }
#panel-customize .cz-tiles {
  background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 16px;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px;
}
#panel-customize .cz-toggle {
  min-height: 56px; border-radius: 12px; border: 1px solid var(--line-2); background: transparent;
  color: var(--fg-3); font: 500 13px var(--font); text-align: left; padding: 10px 12px;
  display: flex; align-items: center; gap: 8px; cursor: pointer;
}
#panel-customize .cz-toggle[aria-pressed="true"] {
  background: var(--surface-2); color: var(--fg); border-color: var(--fg);
}
#panel-customize .cz-toggle:disabled { opacity: 0.45; cursor: not-allowed; }
#panel-customize .cz-check {
  width: 18px; height: 18px; border-radius: 5px; border: 1px solid var(--line-2); flex: 0 0 18px;
}
#panel-customize .cz-toggle[aria-pressed="true"] .cz-check { background: var(--fg); border-color: var(--fg); }
#panel-customize .cz-preview {
  background: var(--surface-0); border: 1px dashed var(--line-2); border-radius: 16px; padding: 16px;
  display: flex; flex-direction: column; gap: 10px;
}
#panel-customize .cz-count { font-size: 12px; color: var(--fg-3); }
#panel-customize .cz-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
#panel-customize .cz-tile {
  box-sizing: content-box; min-height: 84px; border-radius: 12px; background: var(--surface); border: 1px solid var(--line);
  padding: 12px; font-size: 12px; color: var(--fg-2);
}
#panel-customize .cz-tile.span2 { grid-column: span 2; }
#panel-customize .cz-row { display: flex; flex-wrap: wrap; gap: 14px; align-items: center; }
#panel-customize .cz-label { font-size: 13px; color: var(--fg-2); }
#panel-customize .ui-seg { gap: 0; background: var(--surface); border: 1px solid var(--line); }
#panel-customize .ui-seg-btn { min-height: 36px; padding: 0 14px; color: var(--fg-2); }
#panel-customize .ui-seg-btn[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
#panel-customize .cz-panel {
  display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--fg-2);
}
#panel-customize .cz-panel input { width: 18px; height: 18px; }
#panel-customize .cz-note { margin: 0; font-size: 13px; color: var(--fg-3); }
#panel-customize .cz-error { margin: 0; color: var(--bad); }
#panel-customize .cz-fact { display: flex; gap: 12px; font-size: 13px; padding: 4px 0; }
#panel-customize .cz-fact span { width: 80px; color: var(--fg-3); }
`;
