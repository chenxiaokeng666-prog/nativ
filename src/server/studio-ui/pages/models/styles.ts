// Models and providers page styles, scoped under #panel-models.
export const modelsCss = String.raw`#panel-models .models { display: flex; flex-direction: column; gap: 14px; }
#panel-models .page-head h1 { font-size: 22px; font-weight: 600; margin: 0 0 4px; }
#panel-models .page-head p { margin: 0; color: var(--fg-2); }
#panel-models .prov-grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
#panel-models .prov-card { display: flex; flex-direction: column; gap: 6px; padding: 12px;
  border: 1px solid var(--line); border-radius: 8px; }
#panel-models .prov-card .state[data-tone="ok"] { color: var(--ok); }
#panel-models .prov-card .state[data-tone="warn"] { color: var(--warn); }
#panel-models .prov-card .via, #panel-models .prov-card .found { color: var(--fg-2); font-size: 12.5px; }
#panel-models .table-wrap { overflow-x: auto; }
#panel-models table { border-collapse: collapse; width: 100%; min-width: 640px; }
#panel-models th, #panel-models td { text-align: left; padding: 8px;
  border-bottom: 1px solid var(--line); vertical-align: top; }
#panel-models tr.locked td { border-top: 1px solid var(--bad); border-bottom: 1px solid var(--bad); }
#panel-models .job { color: var(--fg-2); font-size: 12.5px; }
#panel-models .seg { display: inline-flex; gap: 4px; }
#panel-models .seg button[aria-pressed="true"] { font-weight: 600; border-color: var(--violet); }
#panel-models .locked-msg { color: var(--bad); font-size: 12.5px; margin: 6px 0 0; }
#panel-models .locked-acts { display: flex; gap: 8px; margin-top: 4px; }
#panel-models .settings { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
#panel-models .settings label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
#panel-models .settings .default { color: var(--fg-3); font-size: 12px; }
#panel-models [data-slot="connect"] { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
#panel-models .conn-state[data-tone="ok"] { color: var(--ok); }
#panel-models .conn-state[data-tone="bad"] { color: var(--bad); }
#panel-models .conn-help { color: var(--fg-3); font-size: 12px; flex-basis: 100%; }
#panel-models .foot-note { color: var(--fg-3); font-size: 12.5px; }
#panel-models .bar { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
`;
