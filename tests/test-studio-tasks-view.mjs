import assert from 'node:assert/strict';
import vm from 'node:vm';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { createStudio, loadModel } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-tasks-view.mjs`.
console.log('--- Starting Studio Tasks page verification ---');

const task = (id, status, deps) => ({
  id, title: `Title of ${id}`, status, assignedSubagent: 'backend', dependencies: deps || [],
  targetFiles: [], verificationCommand: 'true', notes: '', isAvailable: status === 'pending' && !deps,
});
const api = {
  milestones: [{ id: 'm1', name: 'Build the board', status: 'in_progress', tasks: [
    task('d-1', 'completed'), task('w-1', 'in_progress'), task('c-1', 'in_progress'),
    task('p-1', 'pending'), task('p-2', 'pending', ['w-1']), task('s-1', 'blocked'),
  ] }],
  telemetry: { taskBreakdowns: [] },
  runs: [{ taskId: 'c-1', status: 'verifying', startedAt: new Date().toISOString() }],
  escalations: [],
};
const worktrees = [
  { taskId: 'w-1', branch: 'agent/task-w-1', isAgentWorktree: true, agent: 'backend', provider: 'claude',
    model: 'sonnet-5-5', filesChanged: 3, aheadOfDev: 2, state: 'working' },
  { taskId: 'd-1', branch: 'agent/task-d-1', isAgentWorktree: true, agent: 'frontend', provider: 'codex',
    model: 'gpt-5', filesChanged: 1, aheadOfDev: 0, state: 'ready' },
];

function setup(stored) {
  const ctx = createStudio();
  const store = stored ? { 'nativ-studio:tasks-tab': stored } : {};
  ctx.localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  ctx.toast = () => {};
  ctx.api = () => Promise.resolve({ worktrees, baseBranch: 'dev' });
  ctx.__store = store;
  loadModel(ctx, api);
  vm.runInContext(wrapPage(pages.find((p) => p.id === 'tasks').script), ctx);
  vm.runInContext(
    'Studio.repaint = function () {}; '
    + 'Studio.pages.flow = { render: function () { return "<i>FLOW</i>"; } };',
    ctx,
  );
  const paint = () => vm.runInContext(
    'Studio.pages.tasks.render({ model: Studio.model, state: Studio.state, fmt: Studio.fmt, ui: Studio.ui })', ctx);
  const press = (name, attrs = {}) => {
    ctx.__el = { getAttribute: (k) => attrs[k] };
    return vm.runInContext(`Studio.pages.tasks.actions['${name}'](__el, {})`, ctx);
  };
  return { ctx, paint, press };
}

const idsIn = (html, col) => {
  const start = html.indexOf(`data-col="${col}"`);
  const end = html.indexOf('data-col=', start + 10);
  const part = html.slice(start, end === -1 ? html.length : end);
  return [...part.matchAll(/data-tid="([^"]+)"/g)].map((m) => m[1]);
};

// Board is the default and has four lanes.
const S = setup();
let html = S.paint();
assert.match(html, /data-tab="board" aria-pressed="true"/, 'Board is default');
for (const name of ['Waiting', 'Working', 'Checking', 'Done']) assert.ok(html.includes(name), name);
assert.deepEqual(idsIn(html, 'waiting'), ['p-1', 'p-2', 's-1']);
assert.deepEqual(idsIn(html, 'working'), ['w-1']);
assert.deepEqual(idsIn(html, 'checking'), ['c-1']);
assert.deepEqual(idsIn(html, 'done'), ['d-1']);
assert.ok(html.includes('after w-1') && html.includes('first try'), 'card notes');
assert.ok(html.includes('class="scroll-x"'), 'board scrolls sideways');
assert.ok(html.includes('data-ms-select'), 'milestone select');
assert.ok(html.includes('stat-tile'), 'stat row uses the shared tile');

// Choice is remembered.
S.press('tasks-tab', { 'data-tab': 'flow' });
assert.equal(S.ctx.__store['nativ-studio:tasks-tab'], 'flow', 'tab saved');
html = S.paint();
assert.ok(html.includes('<i>FLOW</i>') && html.includes('scroll-x'), 'flow tab scrolls');
assert.ok(setup('flow').paint().includes('FLOW'), 'stored tab restored');

// Worktrees tab: rows, states, actions, no merge button.
S.press('tasks-tab', { 'data-tab': 'worktrees' });
await vm.runInContext('Studio.pages.tasks.onShow()', S.ctx);
await new Promise((r) => setTimeout(r, 0));
html = S.paint();
for (const part of ['wt-branch', 'wt-sub', 'wt-files', 'wt-state', 'ui-btn-outline', 'wt-list']) {
  assert.ok(html.includes('class="' + part) || html.includes(part + '"') || html.includes(part + ' '),
    'card part ' + part);
}
assert.ok(!html.includes('<table') && !html.includes('<th'), 'cards, not a table');
assert.ok(html.includes('<code>dev</code>'), 'base branch in the intro');
assert.ok(html.includes('2 commits ahead of dev'), 'commits ahead of the base');
assert.ok(!/lane|session/i.test(html.replace(/side by side/g, '')), 'no lane or session id on a card');
assert.ok(html.includes('2 tasks are running side by side'), 'intro');
assert.ok(html.includes('2 commits ahead') && html.includes('verified'), 'ahead and verified');
assert.ok(html.includes('Ready to merge') && html.includes('Working'), 'states');
assert.ok(html.includes('claude') && html.includes('sonnet-5-5'), 'agent and model');
assert.ok(html.includes('data-act="tasks-wt-log" data-tid="w-1"'), 'Transcript on working');
assert.ok(html.includes('data-act="tasks-wt-open" data-tid="d-1"'), 'Details on ready');
assert.ok(!/merge"|>Merge</i.test(html.replace(/Ready to merge|merges a copy/g, '')), 'no merge button');

// Every worktree field shows, and a failed load shows Retry.
for (const w of worktrees) {
  for (const field of [w.branch, w.agent, w.provider, w.model, `${w.filesChanged} file${w.filesChanged === 1 ? '' : 's'} changed`]) {
    assert.ok(html.includes(field), `worktree ${w.taskId} shows ${field}`);
  }
}
assert.equal((html.match(/class="wt-card"/g) || []).length, 2, 'one card per worktree');
assert.ok(!html.includes('data-act="wt-'), 'no old worktree actions');
const F = setup();
F.ctx.api = () => Promise.reject(new Error('boom'));
F.press('tasks-tab', { 'data-tab': 'worktrees' });
await vm.runInContext('Studio.pages.tasks.onShow()', F.ctx);
await new Promise((r) => setTimeout(r, 0));
html = F.paint();
assert.ok(html.includes('boom') && html.includes('data-act="tasks-wt-retry"'), 'error with Retry');
const NONE = setup();
NONE.ctx.api = () => Promise.resolve({ worktrees: [] });
NONE.press('tasks-tab', { 'data-tab': 'worktrees' });
await vm.runInContext('Studio.pages.tasks.onShow()', NONE.ctx);
await new Promise((r) => setTimeout(r, 0));
assert.ok(NONE.paint().includes('No task is running in its own copy of the code right now.'),
  'empty worktrees');

// Board cards: each task shows id, title, agent and an open action in its lane.
const B = setup();
html = B.paint();
const lanes = { 'd-1': 'done', 'w-1': 'working', 'c-1': 'checking', 'p-1': 'waiting',
  'p-2': 'waiting', 's-1': 'waiting' };
for (const [id, col] of Object.entries(lanes)) {
  assert.ok(idsIn(html, col).includes(id), `${id} sits in ${col}`);
  assert.ok(html.includes(`Title of ${id}`), `${id} title`);
  assert.ok(html.includes(`data-act="tasks-open" data-tid="${id}"`), `${id} opens the inspector`);
  assert.ok(html.includes('class="twho">backend'), `${id} role chip`);
  assert.ok(!html.includes(`data-act="task-dispatch" data-tid="${id}"`), `${id} has no dispatch`);
}
for (const [col, n] of [['waiting', 3], ['working', 1], ['checking', 1], ['done', 1]]) {
  assert.ok(html.includes(`data-col="${col}"`), `${col} lane renders`);
  assert.equal(idsIn(html, col).length, n, `${col} count`);
}
for (const label of ['tasks in m1', 'done and verified', 'being worked on', 'blocked']) {
  assert.ok(html.includes(label), `stat ${label}`);
}
for (const tab of ['board', 'flow', 'worktrees']) {
  assert.ok(html.includes(`data-tab="${tab}"`), `tab ${tab}`);
}
assert.ok(html.includes('data-act="tasks-add"'), 'Add task button');
assert.ok(html.includes('style="color:var(--bad)">blocked<'), 'blocked card note in red');
assert.ok(html.includes('ready'), 'ready card note');

// A stored unknown tab falls back to Board, and clicks open the inspector.
assert.match(setup('nonsense').paint(), /data-tab="board" aria-pressed="true"/, 'unknown tab');
for (const tab of ['flow', 'worktrees']) {
  const T = setup(tab);
  assert.match(T.paint(), new RegExp(`data-tab="${tab}" aria-pressed="true"`), `${tab} restored`);
  assert.match(T.paint(), /data-tab="board" aria-pressed="false"/, `board not pressed on ${tab}`);
}
const O = setup();
vm.runInContext('Studio.calls = []; Studio.openTask = function (id) { Studio.calls.push("o:" + id); };'
  + ' Studio.taskAction = function (n, id) { Studio.calls.push(n + ":" + id); };', O.ctx);
O.press('tasks-open', { 'data-tid': 'w-1' });
O.press('tasks-wt-open', { 'data-tid': 'd-1' });
O.press('tasks-wt-log', { 'data-tid': 'w-1' });
assert.deepEqual([...O.ctx.Studio.calls], ['o:w-1', 'o:d-1', 'logs:w-1'], 'actions route');
assert.ok(vm.runInContext('Studio.pages.tasks.skeleton()', O.ctx).includes('Tasks'), 'skeleton');
assert.ok(vm.runInContext('Studio.pages.tasks.render({ model: { milestones: [] }, state: {}, ui: Studio.ui })',
  O.ctx).includes('No plan yet'), 'no plan copy');

// Static spot checks on the Board markup and page module.
const page = pages.find((p) => p.id === 'tasks');
html = B.paint();
assert.equal(page.id, 'tasks', 'page id');
assert.equal(page.label, 'Tasks', 'page label');
assert.equal(page.group, 'now', 'page group');
assert.ok(page.css.includes('#panel-tasks'), 'styles are scoped');
assert.ok(page.css.includes('overflow-x: auto'), 'sideways scroll rule');
assert.ok(page.css.includes('.board'), 'board styles');
assert.ok(page.css.includes('.wt-card'), 'worktree card styles');
assert.ok(!page.css.includes('`'), 'css has no backtick');
assert.ok(typeof page.script === 'string', 'script is a string');
assert.ok(page.script.includes("registerPage('tasks'"), 'registers tasks');
assert.ok(!page.script.includes('wt-merge'), 'no merge hook');
assert.ok(!page.script.includes('worktrees/action'), 'no merge endpoint');
assert.ok(!page.script.includes('Merge to'), 'no merge dialog');
assert.ok(page.script.includes('Studio.tiles.stat'), 'uses the stat tile');
assert.ok(page.script.includes('ui-btn-outline'), 'uses the shared outline button');
assert.ok(page.script.includes('/api/pipeline/worktrees'), 'reads worktrees');
assert.ok(page.script.includes('nativ-studio:tasks-tab'), 'storage key');
assert.ok(html.includes('class="board"'), 'board element');
assert.ok(html.includes('class="tseg"'), 'segmented tabs');
assert.ok(html.includes('role="group" aria-label="Tasks view"'), 'tabs are a labelled group');
assert.ok(html.includes('<h1>Tasks</h1>'), 'heading');
assert.ok(html.includes('Build the board'), 'milestone name');
assert.ok(html.includes('class="count">3<'), 'waiting count');
assert.ok(html.includes('class="count">1<'), 'single counts');
assert.ok(!html.includes('Up next'), 'old lane names gone');
assert.ok(!html.includes('Stuck'), 'old stuck lane gone');
assert.ok(!html.includes('Show all'), 'no cap link');
assert.ok(!html.includes('Other milestones'), 'no history list');
assert.ok(!html.includes('data-mode="list"'), 'no list toggle');
assert.ok(!html.includes('<table'), 'board has no table');
assert.ok(!/>Merge</.test(html), 'board has no merge button');
assert.ok(!html.includes('Dispatch'), 'board has no dispatch button');
assert.ok(html.includes('try 1 of 3'), 'running note');
assert.ok(html.includes('class="tmeta"'), 'role chip and note on cards');
assert.ok(html.includes('class="tstats"'), 'stat row');
assert.ok(html.includes('data-act="tasks-tab" data-tab="flow"'), 'flow tab action');
assert.ok(html.includes('data-act="tasks-tab" data-tab="worktrees"'), 'worktrees tab action');
assert.ok(html.includes('+ Add task'), 'add task label');
assert.ok(html.includes('class="col-empty"') === false, 'no empty lane in the fixture');
assert.ok(typeof page.script === 'string' && page.script.length > 1000, 'script is substantial');
assert.equal(S.ctx.__store['nativ-studio:tasks-tab'], 'worktrees', 'last tab choice stored');
assert.equal(typeof S.ctx.Studio.pages.tasks.actions['tasks-tab'], 'function', 'tab action registered');
assert.equal(typeof S.ctx.Studio.pages.tasks.actions['tasks-add'], 'function', 'add action registered');
assert.equal(typeof S.ctx.Studio.pages.tasks.actions['tasks-wt-retry'], 'function', 'retry registered');
assert.equal(S.ctx.Studio.pages.tasks.deps.slice().sort().join(), 'agents,escalations,runs,tasks', 'deps');

// Real Flow page inside the Tasks page: styled by a class that exists outside #panel-flow, and clickable.
function realFlow() {
  const R = setup('flow');
  // d-1 -> w-1 -> p-2 makes the direct d-1 -> p-2 link implied.
  const linked = JSON.parse(JSON.stringify(api));
  const byId = (id) => linked.milestones[0].tasks.find((t) => t.id === id);
  byId('w-1').dependencies = ['d-1'];
  byId('p-2').dependencies = ['w-1', 'd-1'];
  loadModel(R.ctx, linked);
  vm.runInContext(wrapPage(pages.find((p) => p.id === 'flow').script), R.ctx);
  vm.runInContext('Studio.calls = []; Studio.repaint = function () { Studio.calls.push("repaint"); };'
    + ' Studio.openTask = function (id) { Studio.calls.push("open:" + id); };'
    + ' Studio.closeDetail = function () { Studio.state.focusTaskId = null; };', R.ctx);
  return R;
}
const flowCss = pages.find((p) => p.id === 'flow').css;
const flowLines = flowCss.split('\n').filter(Boolean);
assert.ok(flowLines.every((l) => l.startsWith('.flow-view ')), 'flow rules hang on .flow-view only');
const classesIn = (h) => new Set([...h.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
function checkTab(R, label) {
  const h = R.paint();
  assert.ok(h.includes('class="flow-view"'), `${label}: flow markup sits in .flow-view`);
  assert.equal((h.match(/<h1>/g) || []).length, 1, `${label}: one heading`);
  assert.equal((h.match(/data-ms-select/g) || []).length, 1, `${label}: one milestone select`);
  const inside = h.slice(h.indexOf('class="flow-view"'));
  const styled = [...classesIn(inside)].filter((c) => flowCss.includes('.' + c));
  assert.ok(!styled.includes('seg') && !/data-act="flow-(mode|implied)"/.test(h), `${label}: no switch`);
  assert.ok(!/implied link|type="checkbox"/.test(h), `${label}: no implied link control`);
  for (const c of styled) {
    assert.ok(flowLines.some((l) => l.includes('.flow-view') && l.includes('.' + c)), `${label}: ${c} rule`);
  }
  return { h, styled };
}
const RF = realFlow();
let rf = checkTab(RF, 'plan');
assert.ok(rf.styled.includes('node') && rf.styled.includes('canvas'), 'plan nodes and canvas styled');
assert.ok(!rf.h.includes('data-from="d-1" data-to="p-2"'), 'the implied link d-1 to p-2 is not drawn');
assert.equal((rf.h.match(/<path class="wire/g) || []).length, 2, 'only d-1 to w-1 and w-1 to p-2 are drawn');
assert.ok(!/data-mode="timeline"|What happened/.test(rf.h), 'no timeline switch in the Tasks Flow tab');
assert.ok(rf.h.includes('An arrow means'), 'the foot sentence is shown');
RF.press('flow-focus', { 'data-id': 'w-1' });
assert.ok(RF.ctx.Studio.calls.includes('open:w-1'), 'flow-focus opens the task');
assert.ok(RF.paint().includes('class="canvas focus"'), 'focus dims the Tasks flow');
RF.press('flow-clear', {});
assert.equal(RF.ctx.Studio.state.focusTaskId, null, 'flow-clear closes');

// All active: a Board view that never writes the shared milestone.
const multi = JSON.parse(JSON.stringify(api));
multi.milestones[0].tasks = multi.milestones[0].tasks.slice(0, 2);
multi.milestones.push(
  { id: 'm0', name: 'Old work', status: 'completed', tasks: [task('x-1', 'completed')] },
  { id: 'm2', name: 'Next work', status: 'pending', tasks: [task('n-1', 'pending'), task('n-2', 'dropped')] },
);
const A = setup();
loadModel(A.ctx, multi);
html = A.paint();
assert.ok(html.includes('value="all-active"') && html.includes('>All active<'), 'select offers All active');
assert.ok(html.lastIndexOf('>All active<') > html.indexOf('m2 '), 'All active comes after the milestones');
assert.ok(!/value="all-active" selected/.test(html), 'not on by default');
A.ctx.Studio.tasksAll = true;
html = A.paint();
assert.match(html, /value="all-active" selected/, 'All active is selected');
assert.ok(html.includes('tasks in active milestones') && !html.includes('tasks in m1'), 'first tile');
assert.deepEqual(idsIn(html, 'waiting'), ['n-1'], 'waiting tasks of every active milestone');
assert.deepEqual(idsIn(html, 'working'), ['w-1'], 'working task of the first milestone');
assert.deepEqual(idsIn(html, 'done'), ['d-1'], 'done task of the first milestone');
assert.ok(!html.includes('data-tid="x-1"'), 'completed milestone is left out');
assert.equal(A.ctx.Studio.state.milestoneId, 'm1', 'shared milestone untouched');
A.press('tasks-tab', { 'data-tab': 'flow' });
html = A.paint();
assert.ok(!/value="all-active" selected/.test(html), 'Flow shows the shared milestone');
A.press('tasks-tab', { 'data-tab': 'board' });
assert.match(A.paint(), /value="all-active" selected/, 'All active returns on Board');
A.ctx.Studio.tasksAll = false;
assert.ok(A.paint().includes('tasks in m1'), 'picking a milestone ends it');
assert.ok(!page.script.includes('localStorage.setItem(KEY, allActive'), 'All active is not stored');

// Empty plan and source hygiene.
const E = createStudio();
loadModel(E, { milestones: [] });
const src = pages.find((p) => p.id === 'tasks').script;
assert.ok(!src.includes('`') && !src.includes('${'), 'no backticks or dollar-brace in client code');
assert.doesNotThrow(() => new vm.Script(wrapPage(src)), 'script parses');
assert.ok(!/[–—]/.test(src), 'no em or en dashes');

console.log('✔ Tasks page render checks passed');
