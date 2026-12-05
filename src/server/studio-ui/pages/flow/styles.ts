// Flow styles, scoped under .flow-view so the Tasks tab can share them.
export const flowCss = String.raw`.flow-view { min-width: 0; }
.flow-view .fl-panel { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 18px; display: flex; flex-direction: column; gap: 12px; min-width: 0; overflow-x: auto; }
.flow-view .fl-top { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
.flow-view .fl-top h2 { margin: 0; font-size: 14px; font-weight: 600; flex: 1 1 200px; }
.flow-view .key { font-size: 12px; color: var(--fg-2); }
.flow-view .key-done, .flow-view .key-working, .flow-view .key-checking, .flow-view .key-waiting { white-space: nowrap; }
.flow-view .key-done i { color: var(--ok); font-style: normal; }
.flow-view .key-working i { color: var(--run); font-style: normal; }
.flow-view .key-checking i { color: var(--warn); font-style: normal; }
.flow-view .key-waiting i { color: var(--fg-3); font-style: normal; }
.flow-view .canvas { position: relative; flex: 0 0 auto; }
.flow-view .canvas svg.wires { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
.flow-view .wire { fill: none; stroke: var(--wire); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transition: opacity .15s, stroke .15s; }
.flow-view .wire.hot { stroke: var(--accent); }
.flow-view .arrow { fill: var(--wire); stroke: none; }
.flow-view .canvas.focus .wire:not(.hot) { opacity: .15; }
.flow-view .node { position: absolute; width: 150px; height: 72px; box-sizing: border-box; padding: 8px 10px; display: flex; align-items: center; background: var(--surface); border: 1px solid var(--line-2); border-radius: 10px; font: inherit; font-size: 13px; line-height: 18px; color: var(--fg-2); text-align: left; cursor: pointer; transition: opacity .15s, box-shadow .15s; }
.flow-view .node b { color: var(--fg); }
.flow-view .node.done { background: var(--ok-soft); border-color: var(--ok); color: var(--fg); }
.flow-view .node.working { background: var(--run-soft); border-color: var(--run); color: var(--fg); }
.flow-view .node.checking { background: var(--warn-soft); border-color: var(--warn); color: var(--fg); }
.flow-view .node.blocked { background: var(--bad-soft); border-color: var(--bad); color: var(--fg); }
.flow-view .node.free { border: 1px dashed var(--ok); }
.flow-view .canvas.focus .node:not(.hot) { opacity: .3; }
.flow-view .node.sel { box-shadow: 0 0 0 3px var(--accent-soft); }
.flow-view .fl-panel { line-height: normal; }
.flow-view .fl-foot { font-size: 12px; color: var(--fg-3); }
`;
