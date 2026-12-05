// Models and providers page styles, scoped under #panel-models.
export const modelsCss = String.raw`#panel-models .models { display: flex; flex-direction: column; gap: 14px; }
#panel-models .page-head h1 { font-size: 22px; font-weight: 600; margin: 0 0 4px; }
#panel-models .page-head p { margin: 0; color: var(--fg-2); }
#panel-models .ui-head-title, #panel-models .ui-head-sub { line-height: normal; }
#panel-models .ui-head { align-items: center; gap: 16px; }
#panel-models .ui-head-text { flex: 1 1 300px; }
#panel-models .fam-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
#panel-models .fam-card { display: flex; flex-direction: column; gap: 10px; padding: 16px; background: var(--surface); border: 1px solid var(--line); border-radius: 16px; }
#panel-models .fam-head { display: flex; flex-direction: column; gap: 10px; }
#panel-models .fam-top { display: flex; align-items: center; gap: 10px; }
#panel-models .fam-avatar { width: 36px; height: 36px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-weight: 700; }
#panel-models .fam-who { flex: 1; min-width: 0; }
#panel-models .fam-name { font-size: 14px; font-weight: 600; line-height: normal; }
#panel-models .fam-via, #panel-models .fam-found, #panel-models .fam-status { font-size: 12px; line-height: normal; }
#panel-models .fam-via, #panel-models .fam-found { color: var(--fg-2); }
#panel-models .fam-act { display: flex; }
#panel-models .fam-act .ui-btn { width: 100%; min-height: 40px; padding: 1px 6px; border-radius: 8px; background: transparent; font-size: 13px; font-weight: 400; }
#panel-models .fam-form { display: flex; flex-direction: column; gap: 10px; }
#panel-models .fam-form:empty { display: none; }
#panel-models .fam-route { display: flex; flex-direction: column; gap: 6px; }
#panel-models .fam-route-name { font-size: 12px; font-weight: 600; }
#panel-models .fam-close { align-self: flex-start; background: none; border: 0; padding: 0; color: var(--fg-2); font-size: 12px; cursor: pointer; }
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
