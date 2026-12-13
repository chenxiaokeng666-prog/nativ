// Cards of the Worktrees tab, sized from the Tasks canvas.
export const worktreesCss = `
#panel-tasks .wt-list { display: flex; flex-direction: column; gap: 12px; }
#panel-tasks .wt-list .wt-intro { font-size: 13px; color: var(--fg-2); margin: 0; }
#panel-tasks .wt-intro code { font-family: var(--mono); font-size: 12px; color: var(--fg); }
#panel-tasks .wt-card {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 16px;
  align-items: center;
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
}
#panel-tasks .wt-who { min-width: 0; }
#panel-tasks .wt-branch { font-family: var(--mono); font-size: 13px; overflow-wrap: anywhere; }
#panel-tasks .wt-who .wt-sub { margin-top: 4px; }
#panel-tasks .wt-sub { font-size: 12px; color: var(--fg-2); }
#panel-tasks .wt-files { font-size: 14px; font-weight: 600; }
#panel-tasks .wt-state { font-size: 13px; font-weight: 500; }
#panel-tasks .wt-card .ui-btn {
  min-height: 42px;
  padding: 0 14px;
  border-radius: 8px;
  background: transparent;
  font-weight: 400;
}
`;
