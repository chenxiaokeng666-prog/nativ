// Right-panel cards: needs you, review summary and message an agent (sizes from the design).
export const rightPanelCss = String.raw`/* Right panel */
.needs-you { display: flex; flex-direction: column; gap: 16px; }
.needs-you .needs-card {
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.needs-you .card-kind { font-size: 12px; font-weight: 500; color: var(--bad); }
.needs-you .card-kind.warn { color: var(--warn); }
.needs-you .card-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.needs-you .needs-row { font-size: 14px; line-height: 1.45; color: var(--fg); }
.needs-you .btn, .review-summary .btn, .message-agent .btn {
  min-height: 40px;
  padding: 0 12px;
  border-radius: 8px;
  font-size: 13px;
}
.needs-you .btn.primary, .review-summary .btn.primary, .message-agent .btn.primary { font-weight: 600; }
.needs-you .btn.outline, .review-summary .btn.outline {
  background: transparent;
  border: 1px solid var(--line-2);
  color: var(--fg);
}
.review-summary .btn.ok-outline {
  background: var(--ok-soft);
  border: 1px solid var(--ok);
  color: var(--ok);
  font-weight: 600;
}
.review-summary .btn.outline { font-weight: 600; }
.review-summary {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--surface);
}
.review-summary .rv-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.review-summary strong { font-size: 14px; font-weight: 500; color: var(--fg); }
.review-summary .rv-text span { font-size: 12px; color: var(--fg-2); }
.review-summary.done { border-color: var(--line); }
.review-summary.done strong { color: var(--fg); }
#bento-right-panel { display: flex; flex-direction: column; gap: 16px; }
.needs-you h3 { margin: 0; display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; }
.needs-you .pill {
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 400;
  background: var(--bad-soft);
  color: var(--bad);
}
.needs-you .card-kind { display: flex; align-items: center; gap: 8px; }
.needs-you .needs-card p { margin: 0; font-size: 14px; line-height: 1.45; }
.needs-you h3, .needs-you .pill { line-height: normal; }
.needs-you h3 .pill { border: 0; margin: 0; font-size: 12px; font-weight: 600; }
.needs-you .card-kind, .needs-you .card-note, .review-summary .rv-text { line-height: normal; }
.needs-you .needs-card[data-kind="destructive"] .card-kind { color: var(--bad); }
.needs-you .btn.primary { border: 0; }
.needs-you .btn.outline { font-weight: 400; }
.needs-you .card-note { font-size: 11px; color: var(--fg-3); }
.needs-you .dec-body { display: flex; flex-direction: column; gap: 4px; }
.needs-you .why { font-size: 13px; line-height: 1.45; color: var(--fg-2); overflow-wrap: anywhere; }
.needs-you .why.dim { color: var(--fg-3); }
.needs-you .why.bad { color: var(--bad); }
.needs-you .btn.link { align-self: flex-start; min-height: 0; padding: 0; background: none; border: 0; }
.needs-you .cmd { font-size: 12px; color: var(--fg-2); overflow-wrap: anywhere; }
.waiting { color: var(--fg-3); font-size: 12.5px; }
.waiting summary { cursor: pointer; padding: 4px 0; }
.waiting .needs-card { margin-top: 8px; }
.needs-you .needs-empty { margin: 0; font-size: 13px; color: var(--fg-3); }
.needs-you .bad { margin: 0; color: var(--bad); font-size: 13px; }
.message-agent {
  display: flex;
  flex-direction: column;
  gap: 12px;
  border-top: 1px solid var(--line);
  padding-top: 16px;
  flex: 1;
}
.message-agent .thread { flex: 1; }
.message-agent .bad { margin: 0; font-size: 13px; color: var(--bad); }
.message-agent .muted { margin: 0; font-size: 13px; color: var(--fg-3); }
.message-agent .msg-row { display: flex; gap: 8px; }
.message-agent .msg-row .btn {
  width: 44px;
  min-height: 44px;
  padding: 1px 6px;
  border: 0;
  font: 400 13.3333px Arial;
  display: flex;
  align-items: center;
  justify-content: center;
}
.message-agent h3 { margin: 0; font-size: 14px; font-weight: 600; line-height: 19px; }
.message-agent .chips { display: flex; flex-wrap: wrap; gap: 6px; }
.message-agent .chips .chip {
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--line-2);
  border-radius: 99px;
  background: transparent;
  color: var(--fg-2);
  font: 600 12px var(--font);
  cursor: pointer;
}
.message-agent .chips .chip[aria-pressed="true"] {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-fg);
}
.message-agent .thread { display: flex; flex-direction: column; gap: 8px; }
.message-agent .bubble {
  align-self: flex-start;
  box-sizing: content-box;
  max-width: 85%;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--run-soft);
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.message-agent .bubble.owner { align-self: flex-end; background: var(--surface-2); }
.message-agent .delivery { font-size: 11px; color: var(--fg-3); line-height: normal; }
.message-agent .msg-form label { line-height: normal; }
.message-agent .msg-form { display: flex; flex-direction: column; gap: 12px; }
.message-agent .msg-form label { font-size: 12px; color: var(--fg-3); }
.message-agent .msg-form input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  padding: 0 12px;
  border: 1px solid var(--line-2);
  border-radius: 10px;
  background: var(--surface);
  color: var(--fg);
  font: 14px var(--font);
}
.message-agent .msg-form .btn { min-height: 44px; border-radius: 10px; }
`;
