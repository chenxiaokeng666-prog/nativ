// Shared header, buttons, pills, segmented switch, state dot and fold (sizes from the approved design).
export const controlsCss = String.raw`/* Shared controls */
.ui-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px; }
.ui-head-text { min-width: 0; }
.ui-head-context { font-size: 12px; color: var(--fg-3); margin-bottom: 4px; }
.ui-head-title { margin: 0; font-size: 26px; font-weight: 600; letter-spacing: -0.02em; color: var(--fg); }
.ui-head-sub { margin: 4px 0 0; font-size: 13px; color: var(--fg-3); }
.ui-head-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.ui-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-family: var(--font);
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, opacity 0.15s;
}
.ui-btn-lg { min-height: 44px; padding: 0 16px; border-radius: 10px; font-size: 14px; }
.ui-btn-sm { min-height: 40px; padding: 0 12px; border-radius: 8px; font-size: 13px; }
.ui-btn-icon { display: inline-flex; width: 16px; height: 16px; }
.ui-btn-icon svg { width: 16px; height: 16px; }
.ui-btn-primary { background: var(--accent); color: var(--accent-fg); border: 1px solid var(--accent); font-weight: 600; }
.ui-btn-primary:hover { background: var(--primary-hover); }
.ui-btn-primary:active { background: var(--primary-active); }
.ui-btn-outline { background: var(--surface); color: var(--fg); border: 1px solid var(--line-2); font-weight: 500; }
.ui-btn-outline:hover { background: var(--surface-2); }
.ui-btn-outline:active { background: var(--line); }
.ui-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.ui-pills { display: flex; flex-wrap: wrap; gap: 8px; }
.ui-pill {
  min-height: 36px;
  padding: 0 12px;
  border-radius: 99px;
  border: 1px solid var(--line-2);
  background: transparent;
  color: var(--fg-2);
  font: 12px var(--font);
  cursor: pointer;
}
.ui-pill:hover { background: var(--surface-2); }
.ui-pill:active { background: var(--line); }
.ui-pill[aria-pressed="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 600; }
.ui-pill:disabled { opacity: 0.45; cursor: not-allowed; }
.ui-seg { display: inline-flex; gap: 2px; padding: 3px; border-radius: 10px; background: var(--surface-2); }
.ui-seg-btn {
  min-height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--fg-2);
  font: 600 12px var(--font);
  cursor: pointer;
}
.ui-seg-btn:hover { color: var(--fg); }
.ui-seg-btn:active { background: var(--line); }
.ui-seg-btn[aria-pressed="true"] { background: var(--surface); color: var(--fg); }
.ui-seg-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.state-dot { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--fg-2); }
.state-dot-idle { --dot: var(--fg-3); }
.state-dot-mark { width: 8px; height: 8px; border-radius: 50%; background: var(--dot, var(--fg-3)); }
.state-dot-ok { --dot: var(--ok); }
.state-dot-run { --dot: var(--run); }
.state-dot-warn { --dot: var(--warn); }
.state-dot-bad { --dot: var(--bad); }
.ui-fold { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; }
.ui-fold-summary { min-height: 40px; padding: 10px 14px; font-size: 14px; font-weight: 600; cursor: pointer; }
.ui-fold-summary:hover { background: var(--surface-2); border-radius: 14px; }
.ui-fold-body { padding: 0 14px 14px; }
.ui-stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
@media (prefers-reduced-motion: reduce) { .ui-btn { transition: none; } }
`;
