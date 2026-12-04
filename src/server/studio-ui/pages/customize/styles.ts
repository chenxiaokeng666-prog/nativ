// Customize page styles, scoped under #panel-customize.
export const customizeCss = String.raw`
#panel-customize .cz { display: flex; flex-direction: column; gap: 14px; }
#panel-customize .cz h1 { font-size: 22px; font-weight: 600; margin: 0; }
#panel-customize .cz-list { display: flex; flex-direction: column; gap: 6px; }
#panel-customize .cz-list label { display: flex; gap: 8px; align-items: center; }
#panel-customize .cz-density, #panel-customize .cz-acts { display: flex; gap: 8px; }
#panel-customize .cz-preview { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
#panel-customize .cz-preview.compact { gap: 4px; font-size: 12px; }
#panel-customize .cz-tile {
  padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface);
}
#panel-customize .cz-tile.span2 { grid-column: span 2; }
#panel-customize .bad { color: var(--bad); }
`;
