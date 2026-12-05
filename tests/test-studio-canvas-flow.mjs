import assert from 'node:assert/strict';
import { renderPage } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-canvas-flow.mjs`.
console.log('--- Starting Studio Flow canvas geometry verification ---');

const task = (id, status, deps = []) => ({
  id, title: `Title of ${id}`, status, assignedSubagent: 'worker', dependencies: deps,
  targetFiles: [], verificationCommand: 'true', notes: '', isAvailable: false,
});
const draw = (tasks) => renderPage('flow', {
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks }],
  telemetry: { taskBreakdowns: [] }, runs: [], escalations: [],
}, { state: { milestoneId: 'm1' } });

const nodes = (html) => Object.fromEntries([...html.matchAll(
  /<button[^>]*data-id="([^"]+)"[^>]*style="left:(\d+)px;top:(\d+)px"/g)]
  .map((m) => [m[1], { x: Number(m[2]), y: Number(m[3]) }]));
const wires = (html) => [...html.matchAll(/<path class="wire[^"]*"[^>]*data-from="([^"]+)" data-to="([^"]+)" d="([^"]+)"/g)]
  .map((m) => ({ from: m[1], to: m[2], d: m[3] }));

// Straight segments of "M x y H x V y ..." as [x1, y1, x2, y2].
function segments(d) {
  const out = [];
  let x = 0, y = 0;
  for (const [, cmd, n] of d.matchAll(/([MHV])\s*(-?\d+)(?:\s+(-?\d+))?/g)) {
    if (cmd === 'M') { [x, y] = [Number(n), Number(d.match(/M-?\d+\s+(-?\d+)/)[1])]; continue; }
    const nx = cmd === 'H' ? Number(n) : x;
    const ny = cmd === 'V' ? Number(n) : y;
    out.push([x, y, nx, ny]);
    [x, y] = [nx, ny];
  }
  return out;
}
const crosses = (seg, box) => {
  const [x1, y1, x2, y2] = seg;
  const lo = (a, b) => Math.min(a, b);
  const hi = (a, b) => Math.max(a, b);
  return hi(x1, x2) > box.x && lo(x1, x2) < box.x + 150 && hi(y1, y2) > box.y && lo(y1, y2) < box.y + 72;
};

// Skipped columns: g-4 needs g-1 (column 0) and g-3 (column 2), so its input skips a column.
const graph = [
  task('g-1', 'completed'), task('g-2', 'completed'), task('g-3', 'in_progress', ['g-1']),
  task('g-4', 'pending', ['g-3', 'g-1', 'g-2']), task('g-5', 'pending', ['g-2']),
  task('g-6', 'pending', ['g-2', 'g-4']), task('g-7', 'pending', ['g-3']),
];
let html = draw(graph);
const at = nodes(html);
assert.equal(Object.keys(at).length, 7, 'every task is a node');
for (const [id, p] of Object.entries(at)) {
  assert.equal((p.x - 16) % 198, 0, `${id} sits on the column grid`);
  assert.equal((p.y - 24) % 112, 0, `${id} sits on the row grid`);
}
assert.deepEqual([at['g-1'].x, at['g-3'].x, at['g-4'].x, at['g-6'].x], [16, 214, 412, 610]);
assert.match(html, /width:150px|class="node/);
assert.ok(html.includes('d="M166'), 'links leave the right edge of a node');

// A link that another path implies is not drawn: g-1 to g-4 and g-2 to g-6.
const links = wires(html).map((w) => `${w.from}>${w.to}`).sort();
assert.deepEqual(links, ['g-1>g-3', 'g-2>g-4', 'g-2>g-5', 'g-3>g-4', 'g-3>g-7', 'g-4>g-6'].sort());
assert.ok(!/Show \d+ implied|implied link/.test(html), 'no implied link control');

// No line runs through a node, and lines into one node share one trunk.
for (const w of wires(html)) {
  for (const [id, box] of Object.entries(at)) {
    if (id === w.from || id === w.to) continue;
    for (const seg of segments(w.d)) assert.ok(!crosses(seg, box), `${w.from}>${w.to} runs through ${id}`);
  }
}
const trunk = (w) => segments(w.d).filter((s) => s[0] === s[2]).map((s) => s[0]).pop();
const into = wires(html).filter((w) => w.to === 'g-4');
assert.equal(into.length, 2);
const bent = into.filter((w) => trunk(w) !== undefined);
assert.ok(bent.length >= 1, 'a line into g-4 bends at the trunk');
assert.equal(new Set(bent.map(trunk)).size, 1, 'bent lines into g-4 share a trunk');
assert.equal(trunk(bent[0]), at['g-4'].x - 24, 'the trunk sits 24px before the node');

// A task with no links takes the first free slot of the linked rows and says it can run now.
const loose = draw([...graph, task('g-8', 'pending')]);
assert.match(loose, /No blockers &middot; can run now|No blockers · can run now/);
assert.ok(nodes(loose)['g-8'], 'the unconnected task is drawn');
assert.equal(Object.keys(nodes(loose)).length, 8);

// 40 tasks, one task, no tasks.
const forty = Array.from({ length: 40 }, (_, i) =>
  task(`t-${i}`, i % 3 ? 'pending' : 'completed', i ? [`t-${i - 1}`] : []));
html = draw(forty);
assert.equal(Object.keys(nodes(html)).length, 40, 'forty tasks render');
assert.equal(wires(html).length, 39);
assert.match(html, /class="canvas" style="width:\d+px/);
html = draw([task('only-1', 'pending')]);
assert.equal(Object.keys(nodes(html)).length, 1);
assert.match(html, /No blockers/);
html = draw([]);
assert.match(html, /This milestone has no tasks yet\./);
assert.ok(!html.includes('class="canvas'));

// The tile scrolls sideways and the foot line is only the sentence.
const css = (await import('../src/server/studio-ui/pages/index.ts')).pages.find((p) => p.id === 'flow').css;
assert.match(css, /\.fl-panel \{[^}]*overflow-x: auto/);
html = draw(graph);
assert.ok(html.includes('An arrow means "must finish first".'));
assert.ok(!/data-act="flow-(mode|implied)"/.test(html));

console.log('Studio Flow canvas geometry checks passed.');
