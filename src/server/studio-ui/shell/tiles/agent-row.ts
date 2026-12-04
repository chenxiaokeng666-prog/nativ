import { esc } from './escape.js';

export interface AgentRowProps {
  name: string;
  provider: string;
  model: string;
  effort?: string | null;
  status?: string;
}

// One agent row with a "provider · model · effort" chip.
export function agentRow(props: AgentRowProps): string {
  const parts = [props.provider, props.model];
  if (props.effort) parts.push(props.effort);
  const chip = parts.map(esc).join(' · ');
  const status = props.status ? `<span class="agent-status">${esc(props.status)}</span>` : '';
  return `<div class="agent-row"><span class="agent-name">${esc(props.name)}</span>`
    + `<span class="chip prov-${esc(props.provider)}">${chip}</span>${status}</div>`;
}
