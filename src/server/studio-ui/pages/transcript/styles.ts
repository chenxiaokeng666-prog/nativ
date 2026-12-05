import { runsListCss } from './runs-list.js';

// Transcript page styles, scoped under #panel-transcripts (values from the Bento transcript canvas).
const runCss = String.raw`
#panel-transcripts .transcript { line-height: normal; display: flex; flex-direction: column; gap: 16px; }
#panel-transcripts .thead { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
#panel-transcripts .thead-text { flex: 1 1 320px; }
#panel-transcripts .thead-acts { display: flex; gap: 12px; }
#panel-transcripts .crumbs { font-size: 13px; color: var(--fg-3); }
#panel-transcripts .crumb-link {
  background: none; border: 0; padding: 0; font: inherit; color: var(--fg-3); cursor: pointer;
}
#panel-transcripts .crumb-link:hover { color: var(--fg); }
#panel-transcripts h1 { margin: 4px 0 0; font-size: 24px; font-weight: 600; letter-spacing: 0; }
#panel-transcripts .ui-btn-outline { background: transparent; font-weight: 400; }
#panel-transcripts .facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
#panel-transcripts .fact {
  background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px;
}
#panel-transcripts .fact-label { font-size: 11px; color: var(--fg-3); }
#panel-transcripts .fact-value { font-size: 14px; font-weight: 600; margin-top: 4px; }
#panel-transcripts .fact-value.mono { font-family: var(--mono); font-size: 12px; font-weight: 400; }
#panel-transcripts .fact-value.ink-ok { color: var(--ok); }
#panel-transcripts .fact-value.ink-bad { color: var(--bad); }
#panel-transcripts .plus, #panel-transcripts .minus { font-size: 12px; font-weight: 400; }
#panel-transcripts .plus { color: var(--ok); }
#panel-transcripts .minus { color: var(--bad); }
#panel-transcripts .ui-pills { gap: 6px; }
#panel-transcripts .ui-pill { font-size: 12px; font-weight: 600; }
#panel-transcripts .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
#panel-transcripts .row { display: flex; flex-direction: column; margin: 0; }
#panel-transcripts .brief { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
#panel-transcripts .brief-head { font-size: 12px; color: var(--fg-3); margin-bottom: 4px; }
#panel-transcripts .brief-text { font-size: 14px; line-height: 1.55; color: var(--fg-2); }
#panel-transcripts .msg { display: flex; gap: 12px; }
#panel-transcripts .av {
  width: 32px; height: 32px; flex: 0 0 32px; border-radius: 8px; display: flex;
  align-items: center; justify-content: center; font-size: 11px; font-weight: 600;
}
#panel-transcripts .bubble {
  flex: 1; border-radius: 12px; padding: 8px 12px; font-size: 14px; line-height: 1.55; background: var(--surface-2);
}
#panel-transcripts .bubble.plain { background: transparent; }
#panel-transcripts .meta { font-size: 11px; color: var(--fg-3); margin-top: 2px; }
#panel-transcripts .tool {
  margin-left: 44px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; overflow: hidden;
}
#panel-transcripts .tool-top { display: flex; align-items: center; gap: 10px; padding: 10px 14px; font-size: 13px; }
#panel-transcripts .tname, #panel-transcripts .ttarget { font-family: var(--mono); font-size: 12px; }
#panel-transcripts .ttarget {
  color: var(--fg-2); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
#panel-transcripts .tres { font-size: 12px; }
#panel-transcripts .diff {
  border-top: 1px solid var(--line); padding: 8px 0; font-family: var(--mono); font-size: 12px; line-height: 1.7;
}
#panel-transcripts .dl { padding: 0 14px; white-space: pre-wrap; }
#panel-transcripts .dl.add { color: var(--ok); background: var(--ok-soft); }
#panel-transcripts .dl.del { color: var(--bad); background: var(--bad-soft); }
#panel-transcripts .dl.ctx { color: var(--fg-3); }
#panel-transcripts .tool-fold { border-top: 1px solid var(--line); padding: 8px 14px; }
#panel-transcripts .raw { margin: 0; font-family: var(--mono); font-size: 12px; white-space: pre-wrap; }
#panel-transcripts .live {
  display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--run); margin-left: 44px;
}
#panel-transcripts .live-dot { width: 8px; height: 8px; border-radius: 99px; background: var(--run); }
#panel-transcripts .tr-empty { color: var(--fg-3); font-size: 13px; margin: 0; }
#panel-transcripts .tr-error { color: var(--bad); margin: 0; }
`;

export const transcriptCss = runCss + runsListCss;
