import type { AttentionCard } from '../../../../core/attention.js';
import { esc } from './escape.js';

export interface NeedsYouRow {
  id: string;
  kind: string;
  text: string;
}

export interface NeedsYouProps {
  cards: AttentionCard[];
  rows: NeedsYouRow[];
  hasKey: boolean;
}

const KIND_LABEL: Record<string, string> = {
  provider_auth: 'Sign-in expired',
  locked_model: 'Model locked',
};

function kindLine(card: AttentionCard): string {
  const label = KIND_LABEL[card.kind] ?? card.kind;
  return card.provider ? `${label} · ${card.provider}` : label;
}

function buttons(card: AttentionCard, hasKey: boolean): string {
  if (!hasKey) return '';
  const html = card.actions.map((a) => {
    const cls = a.recommended ? 'btn primary' : 'btn outline';
    const label = a.recommended ? `${a.label} (Recommended)` : a.label;
    return `<button type="button" class="${cls}" data-card="${esc(card.id)}"`
      + ` data-action="${esc(a.id)}">${esc(label)}</button>`;
  });
  return `<div class="card-actions">${html.join('')}</div>`;
}

function cardHtml(card: AttentionCard, hasKey: boolean): string {
  return `<article class="needs-card" data-kind="${esc(card.kind)}">`
    + `<div class="card-kind warn">${esc(kindLine(card))}</div>`
    + `<p>${esc(card.message)}</p>${buttons(card, hasKey)}</article>`;
}

function rowHtml(row: NeedsYouRow): string {
  return `<div class="needs-row" data-kind="${esc(row.kind)}">${esc(row.text)}</div>`;
}

export function needsYouHtml(props: NeedsYouProps): string {
  const open = props.cards.filter((c) => !c.resolvedAt);
  const count = open.length + props.rows.length;
  const head = `<h3>Needs you <span class="pill bad">${count}</span></h3>`;
  const cards = open.map((c) => cardHtml(c, props.hasKey)).join('');
  return `<section class="needs-you">${head}${cards}${props.rows.map(rowHtml).join('')}</section>`;
}
