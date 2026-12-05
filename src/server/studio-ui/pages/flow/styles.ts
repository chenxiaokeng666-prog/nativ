// Flow styles, scoped under .flow-view so the Tasks tab can share them.
export const flowCss = String.raw`.flow-view .seg { display: inline-flex; border: 1px solid var(--line); border-radius: var(--r-control); overflow: hidden; background: var(--surface); }
.flow-view .seg button { border: 0; background: none; padding: 0 12px; height: 30px; font-size: 13px; color: var(--fg-2); cursor: pointer; }
.flow-view .seg button + button { border-left: 1px solid var(--line); }
.flow-view .seg button[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); font-weight: 500; }
.flow-view .fl-panel { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-card); min-width: 0; overflow: hidden; }
.flow-view .fl-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; padding: 12px 16px; }
.flow-view .fl-bar .right { margin-left: auto; display: flex; gap: 14px; align-items: center; flex-wrap: wrap; font-size: 12.5px; color: var(--fg-3); }
.flow-view .flow-wrap { overflow: auto; max-height: 72vh; position: relative; border-top: 1px solid var(--line); }
.flow-view .canvas { position: relative; }
.flow-view .canvas svg.wires { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
.flow-view .wire { fill: none; stroke: var(--line-2); stroke-width: 1.5; transition: opacity .15s, stroke .15s; }
.flow-view .wire.implied { stroke-dasharray: 4 4; }
.flow-view .wire.hot { stroke: var(--accent); stroke-width: 2; }
.flow-view .canvas.focus .wire:not(.hot) { opacity: .15; }
.flow-view .lane-band { position: absolute; left: 0; right: 0; border-top: 1px solid var(--line); }
.flow-view .lane-band:nth-child(even) { background: color-mix(in srgb, var(--surface-2) 45%, transparent); }
.flow-view .lane-label { position: sticky; left: 0; width: 128px; padding: 10px 12px; display: flex; flex-direction: column; gap: 2px; background: var(--surface); border-right: 1px solid var(--line); height: 100%; z-index: 2; }
.flow-view .lane-label .faint { font-size: 11.5px; }
.flow-view .round-head { position: absolute; top: 0; height: 30px; display: flex; align-items: center; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--fg-3); }
.flow-view .node { position: absolute; display: flex; flex-direction: column; justify-content: center; gap: 3px; padding: 7px 10px; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-control); text-align: left; cursor: pointer; transition: opacity .15s, border-color .15s, box-shadow .15s; z-index: 1; }
.flow-view .node:hover { border-color: var(--line-2); box-shadow: var(--shadow); }
.flow-view .node.in_progress { border-color: color-mix(in srgb, var(--run) 50%, var(--line)); background: color-mix(in srgb, var(--run-soft) 55%, var(--surface)); }
.flow-view .node.blocked { border-color: color-mix(in srgb, var(--bad) 50%, var(--line)); background: color-mix(in srgb, var(--bad-soft) 55%, var(--surface)); }
.flow-view .node .l1 { display: flex; align-items: center; gap: 6px; }
.flow-view .node .l1 .d { margin-left: auto; font: 11px var(--mono); color: var(--fg-3); }
.flow-view .node .l1 .mono { font-size: 11px; }
.flow-view .node .title { font-size: 12.5px; line-height: 1.3; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.flow-view .canvas.focus .node:not(.hot) { opacity: .3; }
.flow-view .node.sel { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
.flow-view .legend { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12px; color: var(--fg-2); align-items: center; }
.flow-view .legend span { display: inline-flex; align-items: center; gap: 6px; }
.flow-view .check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--fg-2); }
.flow-view .stats { display: flex; flex-wrap: wrap; }
.flow-view .stats > div { padding: 12px 16px; display: flex; flex-direction: column; gap: 1px; min-width: 140px; }
.flow-view .stats > div + div { border-left: 1px solid var(--line); }
.flow-view .stats .k { font-size: 12px; color: var(--fg-3); }
.flow-view .stats .v { font-size: 17px; font-weight: 600; font-variant-numeric: tabular-nums; }
.flow-view .stats .s { font-size: 12px; color: var(--fg-2); }
.flow-view svg.tl { display: block; }
.flow-view svg.tl text { font-family: var(--font); font-size: 11px; fill: var(--fg-3); }
.flow-view svg.tl .lane-t { fill: var(--fg); font-weight: 500; font-size: 12px; }
.flow-view svg.tl .grid { stroke: var(--line); stroke-width: 1; }
.flow-view svg.tl .band { fill: var(--surface-2); opacity: .5; }
.flow-view svg.tl .gap { fill: var(--surface-2); }
.flow-view svg.tl .gap-line { stroke: var(--line-2); stroke-dasharray: 3 3; }
.flow-view svg.tl .bar-w { fill: color-mix(in srgb, var(--ok) 30%, var(--surface)); stroke: var(--ok); stroke-width: 1; cursor: pointer; }
.flow-view svg.tl .bar-c { fill: var(--ok); pointer-events: none; }
.flow-view svg.tl .bar-w.in_progress { fill: url(#fl-stripes); stroke: var(--run); }
.flow-view svg.tl .bar-w.blocked { fill: color-mix(in srgb, var(--bad) 22%, var(--surface)); stroke: var(--bad); }
.flow-view svg.tl .bar-w:hover { stroke-width: 2; }
.flow-view svg.tl .bar-l { fill: var(--fg); font-size: 11px; pointer-events: none; font-family: var(--mono); }
.flow-view svg.tl .now-line { stroke: var(--run); stroke-width: 1.5; }
.flow-view svg.tl .stripe-a { fill: var(--run-soft); }
.flow-view svg.tl .stripe-b { fill: color-mix(in srgb, var(--run) 30%, var(--surface)); }
.flow-view .fl-untimed { padding: 12px 16px; border-top: 1px solid var(--line); font-size: 12.5px; color: var(--fg-3); }
.flow-view .fl-untimed button { border: 0; background: none; padding: 0; color: var(--fg-2); cursor: pointer; }
.flow-view .fl-untimed button:hover { text-decoration: underline; }
`;
