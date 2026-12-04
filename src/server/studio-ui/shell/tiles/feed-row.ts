import { esc } from './escape.js';

export interface FeedRowProps {
  title: string;
  detail?: string;
  time?: string;
  kind?: string;
}

// One line in an activity feed.
export function feedRow(props: FeedRowProps): string {
  const kind = props.kind ? ` feed-${esc(props.kind)}` : '';
  const detail = props.detail ? `<span class="feed-detail">${esc(props.detail)}</span>` : '';
  const time = props.time ? `<time class="feed-time">${esc(props.time)}</time>` : '';
  return `<div class="feed-row${kind}"><span class="feed-title">${esc(props.title)}</span>`
    + `${detail}${time}</div>`;
}
