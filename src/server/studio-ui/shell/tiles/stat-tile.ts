import { esc } from './escape.js';

export interface StatTileProps {
  label: string;
  value: number | string | null | undefined;
  unit?: string;
  hint?: string;
}

// Money is never shown as $0 when the price is unknown.
export function formatPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return 'price unknown';
  return `$${value.toFixed(2)}`;
}

// A labelled number.
export function statTile(props: StatTileProps): string {
  const empty = props.value === null || props.value === undefined || props.value === '';
  const value = empty ? '-' : `${esc(props.value)}${props.unit ? esc(props.unit) : ''}`;
  const hint = props.hint ? `<div class="stat-hint">${esc(props.hint)}</div>` : '';
  return `<div class="stat-tile"><div class="stat-label">${esc(props.label)}</div>`
    + `<div class="stat-value">${value}</div>${hint}</div>`;
}
