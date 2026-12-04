// Agents page styles, scoped under #panel-agents.
export const agentsCss = String.raw`#panel-agents .agents { display: flex; flex-direction: column; gap: 12px; }
#panel-agents .page-head h1 { font-size: 22px; font-weight: 600; margin: 0 0 4px; }
#panel-agents .page-head p { margin: 0; color: var(--fg-2); }
#panel-agents .chips { display: flex; gap: 8px; flex-wrap: wrap; }
#panel-agents .agent-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
#panel-agents .agent-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; }
#panel-agents .agent-card .who { display: flex; align-items: center; gap: 8px; font-weight: 600; }
#panel-agents .agent-card .avatar { width: 28px; height: 28px; border-radius: 50%; background: var(--surface); display: inline-flex; align-items: center; justify-content: center; }
#panel-agents .agent-card .state[data-tone="run"] { color: var(--run); }
#panel-agents .agent-card .state[data-tone="warn"] { color: var(--warn); }
#panel-agents .agent-card .doing { color: var(--fg-2); font-size: 12.5px; overflow-wrap: anywhere; }
#panel-agents .agent-card .stats { display: flex; gap: 12px; font-size: 12px; color: var(--fg-2); }
#panel-agents .agent-card .acts { display: flex; gap: 8px; }
#panel-agents .foot-note { color: var(--fg-3); font-size: 12.5px; }
`;
