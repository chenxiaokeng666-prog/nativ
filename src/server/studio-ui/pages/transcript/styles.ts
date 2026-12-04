// Transcript page styles, scoped under #panel-transcripts.
export const transcriptCss = String.raw`
#panel-transcripts .transcript { display: flex; flex-direction: column; gap: 12px; }
#panel-transcripts .crumbs { color: var(--fg-3); font-size: 12.5px; }
#panel-transcripts .head { display: flex; justify-content: space-between; align-items: center; }
#panel-transcripts .head h1 { font-size: 22px; font-weight: 600; margin: 0; }
#panel-transcripts .acts, #panel-transcripts .chips { display: flex; gap: 8px; flex-wrap: wrap; }
#panel-transcripts .facts { display: flex; gap: 24px; flex-wrap: wrap; margin: 0; }
#panel-transcripts .facts dt { color: var(--fg-3); font-size: 12px; }
#panel-transcripts .facts dd { margin: 0; font-weight: 600; }
#panel-transcripts .rows {
  list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px;
}
#panel-transcripts .row .card, #panel-transcripts .row .edit, #panel-transcripts .row .check {
  padding: 10px; border: 1px solid var(--line); border-radius: 8px;
}
#panel-transcripts .msg { display: flex; gap: 8px; }
#panel-transcripts .msg small { color: var(--fg-3); }
#panel-transcripts .avatar {
  width: 28px; height: 28px; border-radius: 50%; background: var(--surface);
  display: inline-flex; align-items: center; justify-content: center;
}
#panel-transcripts .tname { color: var(--run); font-weight: 600; }
#panel-transcripts code { font-family: var(--mono); }
#panel-transcripts .diff {
  margin: 8px 0 0; overflow-x: auto; font-family: var(--mono); font-size: 12px;
}
#panel-transcripts .diff .add { background: var(--ok-soft); color: var(--ok); display: block; }
#panel-transcripts .diff .del { background: var(--bad-soft); color: var(--bad); display: block; }
#panel-transcripts .ok { color: var(--ok); }
#panel-transcripts .bad { color: var(--bad); }
#panel-transcripts .check b[data-pass="true"] { color: var(--ok); }
#panel-transcripts .check b[data-pass="false"] { color: var(--bad); }
#panel-transcripts .tail { color: var(--fg-2); }
`;
