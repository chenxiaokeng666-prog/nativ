// Agents page styles, scoped under #panel-agents.
export const agentsCss = String.raw`#panel-agents .agents { display: flex; flex-direction: column; gap: 18px; }
#panel-agents .ui-head { align-items: center; gap: 16px; }
#panel-agents .ui-head-text { flex: 1 1 300px; }
#panel-agents .ui-head-title, #panel-agents .ui-head-sub, #panel-agents .agent-card div, #panel-agents .agent-chip { line-height: normal; }
#panel-agents .ui-pills { gap: 6px; }
#panel-agents .ui-pill[aria-pressed="true"] { border: 0; }
#panel-agents .agent-acts .ui-btn { min-height: 42px; padding: 0; }
#panel-agents .agent-acts .ui-btn-primary { border: 0; }
#panel-agents .agent-acts .ui-btn-outline { background: transparent; font-weight: 400; }
#panel-agents .agent-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
#panel-agents .agent-card { display: flex; flex-direction: column; gap: 12px; padding: 16px; background: var(--surface); border: 1px solid var(--line); border-radius: 16px; }
#panel-agents .agent-top { display: flex; align-items: center; gap: 12px; }
#panel-agents .agent-avatar-lg { width: 40px; height: 40px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-weight: 600; }
#panel-agents .agent-who { flex: 1; min-width: 0; }
#panel-agents .agent-title { font-size: 15px; font-weight: 600; }
#panel-agents .agent-state { font-size: 12px; }
#panel-agents .agent-doing { font-size: 13px; color: var(--fg-2); line-height: 1.45; min-height: 38px; overflow-wrap: anywhere; }
#panel-agents .agent-chips { display: flex; flex-wrap: wrap; gap: 6px; }
#panel-agents .agent-chip { font-family: var(--mono); font-size: 11px; border: 1px solid var(--line-2); border-radius: 6px; padding: 4px 8px; }
#panel-agents .agent-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; background: var(--surface-2); border-radius: 10px; padding: 10px; }
#panel-agents .agent-stat-value { font-size: 16px; font-weight: 600; }
#panel-agents .agent-stat-label { font-size: 11px; color: var(--fg-2); }
#panel-agents .agent-acts { display: flex; gap: 8px; }
#panel-agents .agent-acts .ui-btn { flex: 1; }
#panel-agents .agents-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; padding: 16px; background: var(--surface); border: 1px dashed var(--line-2); border-radius: 16px; color: var(--fg-2); }
#panel-agents .agents-foot-text { flex: 1 1 360px; font-size: 13px; line-height: 1.5; }
#panel-agents .agents-foot-text strong { color: var(--fg); }
#panel-agents .agents-foot-link { background: none; border: 0; padding: 0; font-size: 13px; color: var(--fg-2); cursor: pointer; }
#panel-agents .agents-empty { color: var(--fg-3); font-size: 13px; margin: 0; }
#panel-agents .agents-error { color: var(--bad); margin: 0; }
`;
