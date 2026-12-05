// Tasks page styles, scoped under #panel-tasks.
export const tasksCss = String.raw`#panel-tasks .tstats { display: flex; gap: 12px; flex-wrap: wrap; margin: 12px 0; }
#panel-tasks .tseg { display: inline-flex; gap: 4px; margin-bottom: 12px; }
#panel-tasks .tseg .seg {
  padding: 4px 12px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: none;
  color: var(--fg-2);
  cursor: pointer;
  font: inherit;
}
#panel-tasks .tseg .seg[aria-pressed="true"] { background: var(--surface); color: var(--fg); }
#panel-tasks .scroll-x { overflow-x: auto; max-width: 100%; }
#panel-tasks .board {
  display: grid;
  grid-template-columns: repeat(4, minmax(220px, 1fr));
  gap: 12px;
  min-width: 920px;
}
#panel-tasks .col { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
#panel-tasks .col-head { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 13px; }
#panel-tasks .col-head .count { color: var(--fg-3); font-weight: 400; }
#panel-tasks .col-empty { color: var(--fg-3); font-size: 12.5px; margin: 0; }
#panel-tasks .tcard {
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
  padding: 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--fg);
  cursor: pointer;
  font: inherit;
}
#panel-tasks .tcard .title { font-weight: 500; overflow-wrap: anywhere; }
#panel-tasks .tcard .meta, #panel-tasks .tcard .note { color: var(--fg-2); font-size: 12px; }
#panel-tasks .tcard.dropped { opacity: .6; }
#panel-tasks .wt-intro { color: var(--fg-2); margin: 0 0 12px; }
#panel-tasks .wt-table { width: 100%; min-width: 720px; border-collapse: collapse; font-size: 13px; }
#panel-tasks .wt-table th {
  text-align: left;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 500;
  color: var(--fg-3);
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
#panel-tasks .wt-table td { padding: 8px 12px; border-bottom: 1px solid var(--line); vertical-align: middle; }
#panel-tasks .flow-bar { margin-bottom: 12px; }
#panel-tasks .tempty { color: var(--fg-2); padding: 24px 0; }
`;
