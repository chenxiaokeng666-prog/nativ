import { esc } from './escape.js';

export interface UsageRingProps {
  used: number;
  limit: number;
  label?: string;
}

// Ring showing used / limit as a percentage, clamped to 0-100.
export function usageRing(props: UsageRingProps): string {
  const ratio = props.limit > 0 ? props.used / props.limit : 0;
  const pct = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
  const label = props.label ? `<span class="ring-label">${esc(props.label)}</span>` : '';
  return `<div class="usage-ring" role="img" aria-label="${pct}% used" style="--pct:${pct}">`
    + `<span class="ring-pct">${pct}%</span>${label}</div>`;
}
