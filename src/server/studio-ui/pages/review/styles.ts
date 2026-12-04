// Review page styles, all scoped under #panel-review. Same row-list look as Activity.
export const reviewCss = String.raw`#panel-review .rv-head {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
#panel-review .rv-head h1 { font-size: 22px; font-weight: 600; margin: 0; letter-spacing: -.01em; }
#panel-review .rv-count { color: var(--fg-3); }
#panel-review .chips { margin-left: auto; display: flex; gap: 4px; }
#panel-review .chip {
  height: 28px; padding: 0 12px; border: 1px solid var(--line); border-radius: 14px;
  background: none; color: var(--fg-2); font: inherit; cursor: pointer; }
#panel-review .chip.on { color: var(--fg); border-color: var(--fg-3); }
#panel-review .rv-list { margin-top: 16px; border-top: 1px solid var(--line); }
#panel-review .rv-row {
  display: flex; gap: 16px; align-items: flex-start; justify-content: space-between;
  padding: 12px 0; border-bottom: 1px solid var(--line); }
#panel-review .rv-main { flex: 1; min-width: 0; display: grid; gap: 4px; }
#panel-review .rv-l1 { display: flex; gap: 12px; align-items: baseline; }
#panel-review .rv-l3 { color: var(--fg-3); font-size: 12px; }
#panel-review .rv-sum { overflow-wrap: anywhere; }
#panel-review .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
#panel-review .rv-kind { font-weight: 500; }
#panel-review .rv-dec, #panel-review .rv-muted { color: var(--fg-3); }
#panel-review .rv-note {
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
#panel-review .rv-note.open { display: inline; }
#panel-review .rv-link {
  border: 0; background: none; padding: 0; color: var(--fg-2); font: inherit; cursor: pointer; }
#panel-review .rv-acts {
  display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
#panel-review .rv-btn {
  height: 28px; padding: 0 10px; border: 1px solid var(--line); border-radius: 6px;
  background: none; color: var(--fg); font: inherit; cursor: pointer; }
#panel-review .rv-btn[disabled] { color: var(--fg-3); cursor: default; }
#panel-review .rv-ask { color: var(--fg-2); }
#panel-review .rv-cmd { display: flex; gap: 8px; align-items: center; }
#panel-review .tip-wrap { position: relative; }
#panel-review .tile, #panel-review .review-summary { margin-top: 16px; }
#panel-review .review-summary { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
#panel-review .rv-note-line { margin: 0 0 8px; color: var(--fg-3); font-size: 12px; }
#panel-review .rv-one { display: flex; gap: 8px; align-items: center; }
#panel-review .rv-one .feed-row { flex: 1; min-width: 0; }
#panel-review .rv-empty { padding: 24px 0; color: var(--fg-2); }
#panel-review .skel { height: 12px; margin: 8px 0; border-radius: 4px; background: var(--line); }
@media (max-width: 1023px) {
  #panel-review .rv-row { flex-direction: column; gap: 8px; }
  #panel-review .rv-main, #panel-review .rv-acts { width: 100%; }
  #panel-review .rv-acts { justify-content: flex-start; }
}
`;
