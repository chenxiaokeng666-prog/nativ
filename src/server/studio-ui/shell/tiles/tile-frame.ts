import { esc } from './escape.js';

export type TileState = 'ready' | 'loading' | 'empty' | 'error';

export interface TileFrameProps {
  title: string;
  state: TileState;
  body?: string;
  emptyText?: string;
  errorText?: string;
  size?: 'span2' | 'row2' | 'full';
}

function stateBody(props: TileFrameProps): string {
  if (props.state === 'loading') return '<div class="skel"></div><div class="skel"></div>';
  if (props.state === 'empty') {
    return `<p class="tile-empty">${esc(props.emptyText ?? 'Nothing here yet.')}</p>`;
  }
  if (props.state === 'error') {
    const text = esc(props.errorText ?? 'This tile could not load.');
    return `<p class="tile-error">${text}</p><button class="tile-retry" data-act="retry">Retry</button>`;
  }
  return props.body ?? '';
}

// Frame for one tile; its state never affects sibling tiles.
export function tileFrame(props: TileFrameProps): string {
  const size = props.size ? ` ${props.size}` : '';
  return `<section class="tile${size}" data-state="${props.state}"><h3>${esc(props.title)}</h3>`
    + `${stateBody(props)}</section>`;
}
