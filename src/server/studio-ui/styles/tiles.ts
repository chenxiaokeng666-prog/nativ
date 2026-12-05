// Shared tile content: stat, progress, ring, agent and feed rows, empty and error states.
export const tilesCss = String.raw`/* Shared tiles (sizes from the approved design) */
.stat-tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 150px;
  padding: 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
}
.stat-tile .stat-value {
  order: -1;
  font-size: 24px;
  font-weight: 600;
  color: var(--fg);
  font-variant-numeric: tabular-nums;
}
.stat-tile .stat-label { font-size: 12px; color: var(--fg-2); }
.stat-tile .stat-hint { font-size: 12px; color: var(--fg-3); }
.progress-tile { display: flex; flex-direction: column; gap: 10px; }
.progress-tile .progress-label { font-size: 14px; font-weight: 600; color: var(--fg); }
.progress-tile .progress-bar { height: 8px; border-radius: 99px; background: var(--line-2); overflow: hidden; }
.progress-tile .progress-bar > * { display: block; height: 100%; background: var(--ok); border-radius: 99px; }
.progress-tile .progress-count { font-size: 12px; color: var(--fg-2); font-variant-numeric: tabular-nums; }
.usage-ring {
  --pct: 0;
  display: grid;
  place-items: center;
  align-content: center;
  width: 112px;
  height: 112px;
  margin: 0 auto;
  border-radius: 50%;
  background: conic-gradient(var(--run) calc(var(--pct) * 1%), var(--line) 0);
  position: relative;
}
.usage-ring::before { content: ""; position: absolute; inset: 12px; border-radius: 50%; background: var(--surface); }
.usage-ring .ring-pct, .usage-ring .ring-label { position: relative; }
.usage-ring .ring-pct { font-size: 24px; font-weight: 600; font-variant-numeric: tabular-nums; }
.usage-ring .ring-label { font-size: 10px; color: var(--fg-3); }
.agent-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 12px;
  background: var(--surface-2);
  min-width: 0;
}
.agent-row .agent-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-row .agent-status { margin-left: auto; font-size: 12px; color: var(--fg-2); white-space: nowrap; }
.agent-row .chip {
  display: inline-block;
  padding: 3px 7px;
  border: 1px solid var(--line-2);
  border-radius: 6px;
  font: 11px var(--mono);
  color: var(--fg-2);
  white-space: nowrap;
}
.agent-row .chip.prov-claude { color: var(--prov-claude); background: var(--prov-claude-soft); }
.agent-row .chip.prov-openai { color: var(--prov-openai); background: var(--prov-openai-soft); }
.agent-row .chip.prov-gemini { color: var(--prov-gemini); background: var(--prov-gemini-soft); }
.feed-row { display: flex; align-items: center; gap: 10px; font-size: 13px; min-width: 0; }
.feed-row .feed-title {
  flex: 1;
  min-width: 0;
  color: var(--fg);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.feed-row .feed-detail {
  color: var(--fg-2);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.feed-row .feed-time { font: 11px var(--mono); color: var(--fg-3); white-space: nowrap; }
.tile .tile-empty { color: var(--fg-2); font-size: 13px; margin: 0; padding: 12px 0; }
.tile .tile-error { color: var(--bad); font-size: 13px; margin: 0 0 8px; }
.tile .tile-retry {
  min-height: 40px;
  padding: 0 12px;
  border: 1px solid var(--line-2);
  border-radius: 8px;
  background: transparent;
  color: var(--fg);
  font: 13px var(--font);
  cursor: pointer;
}
.tile .tile-retry:hover { background: var(--surface-2); }
`;
