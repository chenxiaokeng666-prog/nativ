import assert from 'node:assert/strict';
import { pureScript, wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { createStudio, loadModel, renderPage, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-flow.mjs`.
console.log('--- Starting Studio Flow page verification ---');

function task(id, status, agent, deps = []) {
  return {
    id, title: `Title of ${id}`, status, assignedSubagent: agent, dependencies: deps,
    targetFiles: [], verificationCommand: 'true', notes: '', isAvailable: false,
  };
}

// a -> b -> c -> e, b -> d, and a -> c is implied because b already needs a.
const m1 = { id: 'm1', name: 'Build: the flow', status: 'in_progress', tasks: [
  task('a-1', 'completed', 'backend'),
  task('b-1', 'completed', 'backend', ['a-1']),
  task('c-1', 'completed', 'frontend', ['a-1', 'b-1']),
  task('d-1', 'completed', 'frontend', ['b-1']),
  task('e-1', 'in_progress', 'qa-tester', ['c-1', 'z-1']),
  task('f-1', 'pending', 'backend'),
  task('x-1', 'dropped', 'backend'),
] };
const m2 = { id: 'm2', name: 'Other work', status: 'pending', tasks: [task('z-1', 'pending', 'backend')] };
const m4 = { id: 'm4', name: 'Empty', status: 'pending', tasks: [] };

const api = { milestones: [m1, m2, m4], telemetry: { taskBreakdowns: [] }, runs: [], escalations: [] };

const count = (html, re) => (html.match(re) || []).length;
const attr = (html, name) => [...html.matchAll(new RegExp(`${name}="([^"]+)"`, 'g'))].map((m) => m[1]);
const nodeTag = (html, id) => html.match(new RegExp(`<button[^>]*data-id="${id}"[^>]*>`))[0];
const plan = (state = {}) => renderPage('flow', api, { state: { milestoneId: 'm1', ...state } });

// Only the selected milestone is drawn, dropped tasks are not, and no link leaves it.
let html = plan();
assert.deepEqual(attr(html, 'data-id').sort(), ['a-1', 'b-1', 'c-1', 'd-1', 'e-1', 'f-1']);
assert.ok(!html.includes('z-1'), 'other milestone task not drawn, not linked');
assert.ok(!html.includes('x-1'), 'dropped task not drawn');
assert.ok(!/data-lane=|Round \d/.test(html), 'no swimlanes or rounds');
assert.ok(!/simulat|scenario|speed/i.test(html), 'no simulation controls');
assert.match(html, /aria-label="Task flow"/);
assert.match(html, /What has to finish before what/);

// The legend lists the four states and the foot line is the one sentence.
for (const word of ['done', 'working', 'checking', 'waiting']) assert.match(html, new RegExp(`</i> ${word}</span>`));
assert.ok(!html.includes('dropped</span>'), 'dropped is not in the legend');
assert.ok(html.includes('An arrow means "must finish first". Tasks with no arrows into them can run in parallel.'));
assert.ok(!/Show \d+ implied|type="checkbox"|What happened|Back to plan|class="seg"/.test(html));

// Columns follow the dependencies inside the milestone only.
const left = (id) => Number(nodeTag(html, id).match(/left:(\d+)px/)[1]);
assert.deepEqual(['a-1', 'b-1', 'c-1', 'd-1', 'e-1'].map(left), [16, 214, 412, 412, 610]);

// Implied links are never drawn.
assert.equal(count(html, /<path class="wire/g), 4, 'four real links');
assert.ok(!html.includes('data-from="a-1" data-to="c-1"'), 'implied link a-1 to c-1 not drawn');

// Node states.
assert.match(nodeTag(html, 'a-1'), /class="node done/);
assert.match(nodeTag(html, 'e-1'), /class="node working/);
assert.match(nodeTag(html, 'f-1'), /class="node free/);
assert.match(html, /No blockers &middot; can run now/);

// Focus set: task, what it needs, what it unblocks; rest dimmed.
html = plan({ focusTaskId: 'c-1' });
const hotIds = ['a-1', 'b-1', 'c-1', 'e-1'];
for (const id of ['a-1', 'b-1', 'c-1', 'd-1', 'e-1', 'f-1']) {
  const hot = / hot[ "]/.test(nodeTag(html, id));
  assert.equal(hot, hotIds.includes(id), `${id} hot state`);
}
assert.match(nodeTag(html, 'c-1'), / sel[ "]/);
assert.match(html, /class="canvas focus"/);
assert.equal(count(html, /class="wire hot"/g), 3, 'a-b, b-c, c-e lit');
assert.ok(!/class="canvas focus"/.test(plan()), 'no dimming without focus');

// Actions: focus click and clear; the mode and implied actions are gone.
function withActions() {
  const ctx = createStudio();
  loadModel(ctx, api);
  ctx.Studio.state.milestoneId = 'm1';
  const calls = [];
  ctx.Studio.repaint = (id) => calls.push(['repaint', id]);
  ctx.Studio.openTask = (id) => calls.push(['open', id]);
  ctx.Studio.closeDetail = () => { calls.push(['close']); ctx.Studio.state.focusTaskId = null; };
  run(ctx, wrapPage(pages.find((p) => p.id === 'flow').script));
  const act = (name, el) => { ctx.__el = el; run(ctx, `Studio.pages.flow.actions['${name}'](__el)`); };
  return { ctx, calls, act, actions: run(ctx, 'Object.keys(Studio.pages.flow.actions)') };
}
const h = withActions();
assert.deepEqual([...h.actions].sort(), ['flow-clear', 'flow-focus']);
h.act('flow-focus', { getAttribute: () => 'b-1' });
assert.equal(h.ctx.Studio.state.focusTaskId, 'b-1');
assert.deepEqual(h.calls.filter((c) => c[0] === 'open'), [['open', 'b-1']]);
h.act('flow-focus', { getAttribute: () => 'b-1' });
assert.equal(h.ctx.Studio.state.focusTaskId, null, 'second click clears');

// A pending-only milestone still draws its own tasks.
assert.match(renderPage('flow', api, { state: { milestoneId: 'm2' } }), /data-id="z-1"/);

// A milestone with no tasks.
const emptyPlan = renderPage('flow', api, { state: { milestoneId: 'm4' } });
assert.match(emptyPlan, /This milestone has no tasks yet\./);
assert.ok(!emptyPlan.includes('class="canvas'));

// Every node: grid position, id and title in its text, a title tooltip, a pressed state.
html = plan();
for (const id of ['a-1', 'b-1', 'c-1', 'd-1', 'e-1', 'f-1']) {
  const tag = nodeTag(html, id);
  const x = Number(tag.match(/left:(\d+)px/)[1]);
  const y = Number(tag.match(/top:(\d+)px/)[1]);
  assert.equal((x - 16) % 198, 0, `${id} column grid`);
  assert.equal((y - 24) % 112, 0, `${id} row grid`);
  assert.match(tag, /aria-pressed="false"/, `${id} pressed state`);
  assert.match(tag, new RegExp(`title="Title of ${id}"`), `${id} tooltip`);
  assert.ok(html.includes(`<b>${id}</b>`), `${id} bold id`);
}

// Every link: an arrow head, right angles only, leaves the right edge and enters the left edge.
const drawn = [...html.matchAll(/<path class="wire[^"]*"[^>]*marker-end="url\(#fl-arrow\)"[^>]*d="([^"]+)"/g)];
assert.equal(drawn.length, 4);
for (const [, d] of drawn) {
  assert.ok(/^M\d+ \d+( [HV]\d+)+$/.test(d), `right angles only: ${d}`);
  assert.equal((Number(d.match(/^M(\d+)/)[1]) - 166) % 198, 0, `leaves a right edge: ${d}`);
  assert.equal((Number(d.match(/H(\d+)$/)[1]) - 16) % 198, 0, `enters a left edge: ${d}`);
}
assert.equal(count(html, /<marker id="fl-arrow"/g), 1, 'one shared arrow head');

// A dropped task never takes part in the graph.
const withDrop = { ...api, milestones: [{ ...m1, tasks: [...m1.tasks,
  task('y-1', 'pending', 'backend', ['x-1'])] }, m2, m4] };
html = renderPage('flow', withDrop, { state: { milestoneId: 'm1' } });
assert.ok(!html.includes('data-from="x-1"') && !html.includes('data-to="x-1"'), 'no link to a dropped task');

// Rows come from the parents: b-1 and c-1 share a-1's row, d-1 drops to the next one.
html = plan();
const top = (id) => Number(nodeTag(html, id).match(/top:(\d+)px/)[1]);
assert.equal(top('a-1'), 24);
assert.equal(top('b-1'), 24);
assert.equal(top('c-1'), 24);
assert.equal(top('d-1'), 136);
assert.equal(top('e-1'), 24);
assert.ok(top('f-1') >= 24, 'the unconnected task sits inside the grid');
assert.notEqual(`${left('f-1')}:${top('f-1')}`, `${left('a-1')}:${top('a-1')}`, 'no two nodes share a slot');

// The canvas is as wide and as tall as its nodes need.
const size = html.match(/class="canvas" style="width:(\d+)px;height:(\d+)px"/);
assert.ok(size, 'canvas size is set');
assert.equal(Number(size[1]), 16 + 3 * 198 + 150 + 16);
assert.equal(Number(size[2]), 24 + 112 + 72 + 24);
assert.match(html, /<svg class="wires" width="776" height="232"/);
assert.match(html, /<h2>What has to finish before what<\/h2>/);
assert.match(html, /class="fl-foot"/);
assert.match(html, /class="fl-top"/);
assert.match(html, /<section class="fl-panel"/);

// The tab shows the shared milestone and is quiet without it.
assert.equal(count(html, /<h1>/g), 1, 'the Flow page has its heading');
assert.ok(!/data-mode="timeline"/.test(html), 'no timeline switch in the header');
assert.ok(!/Clear highlight|Click a task to light up/.test(html), 'nothing else on the tab');
assert.ok(!/<label|<input/.test(html), 'no form control on the tab');
assert.ok(!/class="legend"|class="lane-band"|class="round-head"/.test(html), 'old chrome is gone');

// Shell contract: page CSS is scoped, client code has no template literals.
const page = pages.find((p) => p.id === 'flow');
assert.ok(page.css.split('\n').filter(Boolean).every((l) => l.startsWith('.flow-view')), 'css scoped');
assert.ok(!page.script.includes('`') && !page.script.includes('${'), 'no backticks or dollar-brace');
assert.ok(pureScript.length > 0);

console.log('Studio Flow page checks passed.');
