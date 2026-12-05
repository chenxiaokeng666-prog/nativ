// Tasks page styles, scoped under #panel-tasks.
export const tasksCss = String.raw`#panel-tasks .tasks { display: flex; flex-direction: column; gap: 18px; }
#panel-tasks .thead { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
#panel-tasks .thead h1 { margin: 0; flex: 1 1 200px; font-size: 26px; font-weight: 600; letter-spacing: -0.02em; line-height: normal; }
#panel-tasks .thead label { font-size: 13px; color: var(--fg-3); line-height: normal; }
#panel-tasks .thead .sel {
  height: auto;
  min-height: 40px;
  padding: 0 10px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface);
  color: var(--fg);
  font-size: 13px;
}
#panel-tasks .thead .ui-btn { padding: 0 14px; border-radius: 10px; font-weight: 400; }
#panel-tasks .tstats { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
#panel-tasks .tstats .stat-tile { min-width: 0; gap: 0; padding: 14px; border-radius: 14px; line-height: normal; }
#panel-tasks .tstats .stat-tile:nth-child(2) .stat-value { color: var(--ok); }
#panel-tasks .tstats .stat-tile:nth-child(3) .stat-value { color: var(--run); }
#panel-tasks .tstats .stat-tile:nth-child(4) .stat-value { color: var(--bad); }
#panel-tasks .tseg {
  display: flex;
  gap: 4px;
  align-self: flex-start;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
}
#panel-tasks .tseg .seg {
  min-height: 40px;
  padding: 0 16px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--fg-2);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
}
#panel-tasks .tseg .seg[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
#panel-tasks .scroll-x { overflow-x: auto; max-width: 100%; }
#panel-tasks .board {
  display: grid;
  grid-template-columns: repeat(4, minmax(190px, 1fr));
  gap: 12px;
  align-items: start;
}
#panel-tasks .col {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 12px;
  background: var(--surface-0);
  border: 1px solid var(--line);
  border-radius: 16px;
}
#panel-tasks .col-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 4px 4px 2px;
  font-size: 13px;
  font-weight: 600;
  line-height: normal;
}
#panel-tasks .col-head .dot { width: 8px; height: 8px; border-radius: 99px; }
#panel-tasks .col-head .count {
  margin-left: auto;
  min-width: 0;
  padding: 0;
  background: transparent;
  border: 0;
  border-radius: 0;
  line-height: normal;
  font-size: 12px;
  font-weight: 400;
  color: var(--fg-3);
}
#panel-tasks .col-empty { color: var(--fg-3); font-size: 12.5px; margin: 0; }
#panel-tasks .tcard {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  text-align: left;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  color: var(--fg);
  cursor: pointer;
  font: inherit;
  line-height: normal;
}
#panel-tasks .tcard .tid { font-family: var(--mono); font-size: 11px; color: var(--fg-3); }
#panel-tasks .tcard .ttitle { font-size: 13px; font-weight: 500; line-height: 1.4; overflow-wrap: anywhere; }
#panel-tasks .tcard .tmeta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
#panel-tasks .tcard .twho { padding: 3px 7px; font-size: 11px; background: var(--surface-2); border-radius: 6px; color: var(--fg-2); }
#panel-tasks .tcard .tnote { font-size: 11px; }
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
#panel-tasks .bad { color: var(--bad); }
#panel-tasks .ui-fold-body .dropped { color: var(--fg-3); }
#panel-tasks .ui-fold-body .row-right { margin-left: auto; }
#panel-tasks .tempty { color: var(--fg-2); padding: 24px 0; }
`;
