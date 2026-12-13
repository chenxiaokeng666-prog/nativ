// Responsive rules for the kept pages and dialogs.
export const responsiveCss = String.raw`/* Responsive */
@media (max-width: 900px) {
  #runner-console-drawer { inset: auto 0 0 0; }
  .panes { grid-template-columns: 1fr; }
  .summary-banner { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hero { grid-template-columns: 1fr; }
  .hero-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 820px) {
  table.grid thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  table.grid, table.grid tbody, table.grid tr, table.grid td { display: block; }
  table.grid tr { padding: 10px 16px; border-bottom: 1px solid var(--border); }
  table.grid tbody tr:last-child { border-bottom: none; }
  table.grid td { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 0; border: none; text-align: right; min-width: 0; }
  table.grid td::before { content: attr(data-label); flex: none; font-size: 12px; color: var(--muted); text-align: left; }
  table.grid tbody tr:hover td { background: none; }
  .path, .cell-sub { max-width: 58vw; }
}
@media (max-width: 640px) {
  .panel-actions, .panel-actions input.input, .panel-actions select.input { width: 100%; max-width: none; }
  .param-grid { grid-template-columns: 1fr; }
  .param-grid .span-2 { grid-column: auto; }
  .record-form-grid { grid-template-columns: 1fr; }
  .diagnostic-banner { flex-direction: column; align-items: flex-start; }
}
/* Bento breakpoints */
@media (max-width: 1599px) {
  :root { --bento-side-w: 220px; --bento-right-w: 320px; --bento-cols: 3; }
}
@media (max-width: 1399px) {
  :root { --bento-side-w: 72px; --bento-cols: 2; }
  .bento-side .nav-text, .bento-side .nav-glabel, .bento-side .nav-badge, .bento-side div.nav-hint { display: none; }
  .bento-side .nav-item, .bento-side button.nav-hint { justify-content: center; }
  .wordmark { display: none; }
  .wordmark.is-rail { display: block; }
}
@media (max-width: 1099px) {
  .bento-app { grid-template-columns: var(--bento-side-w) minmax(0, 1fr); }
  #bento-right-panel { grid-column: 1 / -1; position: static; height: auto; border-left: 0; border-top: 1px solid var(--line); }
}
@media (max-width: 720px) {
  :root { --bento-cols: 1; }
  .bento-app { grid-template-columns: minmax(0, 1fr); }
  .bento-side { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--line); }
  .bento-side .nav-text, .bento-side .nav-glabel { display: inline; }
  .bento-side div.nav-hint { display: flex; }
  .bento-side .nav-item, .bento-side button.nav-hint { justify-content: flex-start; }
  .wordmark { display: block; }
  .wordmark.is-rail { display: none; }
  #bento-right-panel { grid-column: auto; }
  .tile.span2, .tile.row2, .tile.full { grid-column: auto; grid-row: auto; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`;
