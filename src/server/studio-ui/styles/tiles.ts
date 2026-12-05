import { chartsCss } from './charts.js';

// Shared tile content: stat, progress, ring, agent and feed rows, empty and error states, charts.
export const tilesCss = chartsCss + String.raw`/* Shared tiles (sizes from the approved design) */
.stat-tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 150px;
  padding: 18px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 16px;
}
section.tile { padding: 18px; border-radius: 16px; }
.tile[data-state="loading"], .tile[data-state="empty"], .tile[data-state="error"] { min-height: 160px; }
.tile .stat-tile { min-width: 0; padding: 0; background: none; border: 0; border-radius: 0; }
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
.usage-ring { display: block; width: 112px; height: 112px; margin: 0 auto; }
.ring-note { margin-top: 10px; font-size: 12px; color: var(--fg-2); text-align: center; }
.agent-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 12px;
  background: var(--surface-2);
  min-width: 0;
}
.agent-row .agent-avatar {
  display: flex;
  flex: 0 0 36px;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
}
.agent-row .agent-main { flex: 1; min-width: 0; }
.agent-row .agent-head { font-size: 14px; font-weight: 500; color: var(--fg); }
.agent-row .agent-task { color: var(--fg-3); font-weight: 400; }
.agent-row .agent-doing { margin-top: 2px; font-size: 12px; color: var(--fg-2); }
.agent-row .agent-main .chip { margin-top: 6px; }
.agent-row .agent-bar { height: 4px; margin-top: 8px; border-radius: 99px; background: var(--line); overflow: hidden; }
.agent-row .agent-bar > span { display: block; height: 4px; background: var(--run); }
.agent-row .agent-bar.unknown { position: relative; }
.agent-row .agent-bar.unknown > span {
  width: 40%;
  background: linear-gradient(90deg, transparent, var(--run), transparent);
  animation: agent-stripe 1.4s linear infinite;
}
.agent-row .agent-bar.unknown.paused > span { animation: none; margin-left: 30%; }
@keyframes agent-stripe { from { transform: translateX(-100%); } to { transform: translateX(250%); } }
@media (prefers-reduced-motion: reduce) {
  .agent-row .agent-bar.unknown > span { animation: none; margin-left: 30%; }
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
.feed-row .feed-dot { flex: 0 0 8px; width: 8px; height: 8px; border-radius: 99px; background: var(--fg-3); }
.feed-row.feed-ok .feed-dot { background: var(--ok); }
.feed-row.feed-warn .feed-dot { background: var(--warn); }
.feed-row.feed-run .feed-dot { background: var(--run); }
.feed-row.feed-bad .feed-dot { background: var(--bad); }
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
