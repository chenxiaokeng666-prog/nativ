// Models and providers page styles, scoped under #panel-models.
export const modelsCss = String.raw`#panel-models .models { display: flex; flex-direction: column; gap: 18px; }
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
#panel-models .mroles { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; overflow-x: auto; }
#panel-models .mroles { line-height: normal; }
#panel-models .fam-card[data-family="claude"] .fam-avatar { color: var(--prov-claude) !important; background: var(--prov-claude-soft) !important; }
#panel-models .fam-card[data-family="openai"] .fam-avatar { color: var(--prov-openai) !important; background: var(--prov-openai-soft) !important; }
#panel-models .fam-card[data-family="gemini"] .fam-avatar { color: var(--prov-gemini) !important; background: var(--prov-gemini-soft) !important; }
#panel-models .mrole-head, #panel-models .mrole-row { display: grid; grid-template-columns: 170px minmax(0, 1.4fr) minmax(0, 1.3fr) 90px; min-width: 640px; gap: 14px; padding: 12px 18px; }
#panel-models .mrole-head { border-bottom: 1px solid var(--line); font-size: 12px; color: var(--fg-3); font-weight: 600; }
#panel-models .mrole-row { border-bottom: 1px solid var(--surface-2); align-items: center; }
#panel-models .mrole-wrap.is-picked .mrole-row { background: var(--surface-2); }
#panel-models .mrole-name { font-size: 14px; font-weight: 600; }
#panel-models .mrole-job { font-size: 12px; color: var(--fg-3); }
#panel-models .mrole-label { position: absolute; left: -9999px; }
#panel-models .mrole-select { width: 100%; min-height: 44px; border-radius: 10px; border: 1px solid var(--line-2); background: var(--surface-2); color: var(--fg); padding: 0 10px; font-size: 13px; font-family: inherit; }
#panel-models .mrole-select[aria-invalid="true"] { border-color: var(--bad); }
#panel-models .mrole-seg { display: flex; background: var(--surface-2); border-radius: 10px; padding: 3px; }
#panel-models .mrole-level { flex: 1; min-height: 38px; padding: 1px 6px; border: 0; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: inherit; cursor: pointer; background: transparent; color: var(--fg-2); }
#panel-models .mrole-level[aria-checked="true"] { background: var(--fg); color: var(--bg); }
#panel-models .mrole-est { text-align: right; font-size: 13px; color: var(--fg-2); }
#panel-models .mrole-head .mrole-est { font-size: 12px; color: var(--fg-3); }
#panel-models .mrole-err { min-width: 640px; box-sizing: border-box; margin: 0 18px 12px; background: var(--bad-soft); border: 1px solid var(--bad-line-strong); border-radius: 12px; padding: 12px 14px; display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; color: var(--bad); }
#panel-models .mrole-msg { flex: 1 1 320px; font-size: 13px; line-height: 1.5; }
#panel-models .mrole-msg strong { color: var(--bad); }
#panel-models .mrole-msg span { color: var(--fg); }
#panel-models .mrole-acts { display: flex; gap: 8px; flex-wrap: wrap; }
#panel-models .mrole-use, #panel-models .mrole-access { min-height: 42px; padding: 0 12px; border-radius: 8px; font-size: 13px; font-family: inherit; cursor: pointer; display: flex; align-items: center; }
#panel-models .mrole-use { border: 0; background: var(--fg); color: var(--bg); font-weight: 600; }
#panel-models .mrole-access { border: 1px solid var(--line-2); background: transparent; color: var(--fg); }
#panel-models .mfoot { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; padding: 14px 18px; }
#panel-models .mfoot-allow { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--fg-2); flex: 1 1 300px; }
#panel-models .mfoot-allow input { width: 18px; height: 18px; margin: 0; }
#panel-models .mfoot-note { flex: 1 1 100%; font-size: 12px; color: var(--fg-3); }
#panel-models .mfoot-refresh, #panel-models .mfoot-save { min-height: 44px; padding: 0 16px; border-radius: 10px; font-size: 14px; font-family: inherit; cursor: pointer; }
#panel-models .mfoot-refresh { border: 1px solid var(--line-2); background: transparent; color: var(--fg); }
#panel-models .mfoot-save { border: 0; background: var(--fg); color: var(--bg); font-weight: 600; }
#panel-models .mfoot-save.is-off { background: var(--line); color: var(--fg-2); cursor: not-allowed; }
#panel-models .more-toggle, #panel-models .more-open { align-self: flex-start; background: none; border: 1px solid var(--line-2); border-radius: 8px; color: var(--fg); padding: 8px 12px; font-size: 13px; font-family: inherit; cursor: pointer; }
#panel-models .more { display: flex; flex-direction: column; gap: 10px; }
#panel-models .more-tier { display: flex; align-items: center; gap: 12px; font-size: 13px; }
#panel-models .locked-msg { color: var(--bad); font-size: 12.5px; margin: 6px 0 0; }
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
