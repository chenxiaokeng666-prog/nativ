// Run list styles, scoped under #panel-transcripts where the list is shown. Row groups, 1px dividers.
export const activityCss = String.raw`#panel-transcripts .runs-list { display: flex; flex-direction: column; gap: 16px; }
#panel-transcripts .lanes { border-top: 1px solid var(--line); }
#panel-transcripts .lane {
  display: flex; gap: 16px; align-items: flex-start; justify-content: space-between;
  padding: 12px 0; border-bottom: 1px solid var(--line); }
#panel-transcripts .lane-main { flex: 1; min-width: 0; display: grid; gap: 4px; }
#panel-transcripts .lane-l1, #panel-transcripts .lane-l2, #panel-transcripts .lane-l3 {
  display: flex; gap: 12px; align-items: baseline; min-width: 0; }
#panel-transcripts .lane-l2 { color: var(--fg-2); }
#panel-transcripts .lane-l3 { color: var(--fg-3); font-size: 12px; flex-wrap: wrap; }
#panel-transcripts .lbl { font-weight: 500; }
#panel-transcripts .mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }
#panel-transcripts .model { color: var(--fg-3); }
#panel-transcripts .ttl, #panel-transcripts .txt {
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
#panel-transcripts .ttl { color: var(--fg-2); }
#panel-transcripts .none, #panel-transcripts .ago, #panel-transcripts .hint { color: var(--fg-3); }
#panel-transcripts .ago { margin-left: auto; white-space: nowrap; }
#panel-transcripts .act-st {
  display: inline-flex; align-items: center; gap: 6px; margin-left: auto; white-space: nowrap; }
#panel-transcripts .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--fg-3); }
#panel-transcripts .act-st-active .dot { background: var(--run); }
#panel-transcripts .act-st-stopped .dot { background: var(--ok); }
#panel-transcripts .act-st-failed .dot { background: var(--bad); }
#panel-transcripts .act-st-paused .dot { background: var(--warn); }
#panel-transcripts .lane-l1 .act-st-active, #panel-transcripts .lane-l1 .act-st-idle,
#panel-transcripts .lane-l1 .act-st-failed { color: var(--fg-2); font-size: 13px; }
#panel-transcripts .lane-l1 .time { color: var(--fg-3); font-size: 12px; }
#panel-transcripts .tok { margin-left: auto; }
#panel-transcripts .lane-actions {
  display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
#panel-transcripts .act-empty { padding: 24px 0; }
#panel-transcripts .act-empty p { margin: 0 0 4px; }
#panel-transcripts .notice { margin: 0; color: var(--fg-2); font-size: 13px; }
#panel-transcripts .skel { height: 12px; margin: 8px 0; border-radius: 4px; background: var(--line); }
#panel-transcripts .feed { list-style: none; margin: 8px 0 0; padding: 0; }
#panel-transcripts .feed li {
  display: flex; gap: 12px; height: 28px; align-items: center; color: var(--fg-2); }
#panel-transcripts .feed .who { width: 110px; color: var(--fg); }
#panel-transcripts .feed .tid { width: 80px; color: var(--fg-3); }
@media (max-width: 1023px) {
  #panel-transcripts .lane { flex-direction: column; gap: 8px; }
  #panel-transcripts .lane-main, #panel-transcripts .lane-actions { width: 100%; }
  #panel-transcripts .lane-l1, #panel-transcripts .lane-l3 { flex-wrap: wrap; }
  #panel-transcripts .lane-actions { justify-content: flex-start; }
}
`;
