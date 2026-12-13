import assert from 'node:assert/strict';
import { createStudio, loadModel, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';

// Run with `npx tsx tests/test-studio-canvas-board.mjs`.
console.log('--- Studio Tasks header, tabs and Board equal the canvas (Bento-Tasks) ---');

const page = pages.find((p) => p.id === 'tasks');
const task = (id, status, deps = []) => ({
  id, title: `Title of ${id}`, status, assignedSubagent: 'worker', dependencies: deps, targetFiles: [],
  verificationCommand: 'true', notes: '', isAvailable: status === 'pending' && !deps.length
});
const api = {
  milestones: [
    { id: 'm1', name: 'Done work', status: 'completed', tasks: [task('task-1', 'completed')] },
    { id: 'm2', name: 'Mission Control', status: 'in_progress', tasks: [
      task('task-10', 'completed'), task('task-11', 'in_progress'), task('task-12', 'in_progress'),
      task('task-13', 'pending', ['task-11']), { ...task('task-14', 'pending'), recommendedModel: 'claude-haiku-5-5' }, task('task-15', 'blocked'),
      task('task-16', 'dropped')
    ] }
  ],
  telemetry: { taskBreakdowns: [] },
  runs: [{ taskId: 'task-12', runId: 'run-12', status: 'verifying', model: 'claude-sonnet-5-5' },
    { taskId: 'task-10', runId: 'run-10', status: 'completed', model: 'claude-haiku-5-5' }],
  escalations: []
};

function setup(stored) {
  const ctx = createStudio();
  const store = stored ? { 'nativ-studio:tasks-tab': stored } : {};
  ctx.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  ctx.toast = () => {};
  ctx.api = () => Promise.resolve({ worktrees: [] });
  ctx.pipe = { agents: { agents: [{ taskId: 'task-11', step: 7, model: 'claude-sonnet-5-5', role: 'worker' },
    { taskId: null, role: 'worker', model: 'claude-haiku-5-5' }] } };
  loadModel(ctx, api);
  run(ctx, wrapPage(page.script));
  run(ctx, 'Studio.repaint = function () {}; Studio.calls = []; Studio.go = function (n) { Studio.calls.push(n); };'
    + ' Studio.openTask = function (id) { Studio.calls.push("task:" + id); };'
    + ' Studio.openTranscript = function (r, t) { Studio.calls.push("log:" + r + ":" + t); };');
  const paint = () => run(ctx, 'Studio.pages.tasks.render({ model: Studio.model, state: Studio.state, ui: Studio.ui })');
  const press = (name, attrs) => {
    ctx.__el = { getAttribute: (k) => attrs[k] };
    return run(ctx, `Studio.pages.tasks.actions['${name}'](__el, {})`);
  };
  return { ctx, store, paint, press };
}

const S = setup();
const html = S.paint();
const col = (key) => {
  const start = html.indexOf(`<section class="col" data-col="${key}"`);
  return html.slice(start, html.indexOf('</section>', start));
};
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// Header: title, label, select at the active milestone, Add task
assert.ok(html.includes('<h1>Tasks</h1>') && html.includes('>Milestone</label>'), 'title and label');
assert.match(html, /<select[^>]*data-fact="milestone"/, 'select carries the milestone fact');
assert.match(html, /<option value="m2" selected>m2 · Mission Control</, 'starts at the active milestone');
assert.ok(html.includes('data-act="tasks-add"') && html.includes('+ Add task'), 'Add task');
console.log('ok header');

// Four stat tiles with the canvas words; the dropped task is not counted
for (const label of ['tasks in m2', 'done and verified', 'being worked on', 'blocked']) {
  assert.ok(html.includes(label), label);
}
assert.equal((html.match(/class="stat-tile"/g) || []).length, 4, 'four tiles');
assert.ok(html.includes('stat-value">6<'), 'six live tasks');
console.log('ok stat tiles');

// Four columns, dots, counts, cards with id, title, role and model, and a coloured note
for (const [key, name, n] of [['waiting', 'Waiting', 3], ['working', 'Working', 1], ['checking', 'Checking', 1],
  ['done', 'Done', 1]]) {
  assert.ok(text(col(key)).startsWith(`${name} ${n}`), text(col(key)));
  assert.ok(col(key).includes('class="dot"'), `${name} dot`);
}
assert.ok(text(col('working')).includes('task-11 Title of task-11 worker · sonnet-5-5 step 7'), 'working card');
assert.ok(text(col('checking')).includes('worker · sonnet-5-5 try 1 of 3'), 'checking card');
assert.ok(col('checking').includes('color:var(--warn)'), 'checking note is amber');
assert.ok(text(col('done')).includes('worker · haiku-5-5 first try'), 'done card');
assert.ok(text(col('waiting')).includes('after 11'), 'waiting names the number');
assert.ok(text(col('waiting')).includes('task-14 Title of task-14 worker · haiku-5-5 ready'), 'planned model');
assert.ok(text(col('waiting')).includes('task-13 Title of task-13 worker after 11'), 'role alone, no borrowed model');
assert.ok(col('waiting').includes('ready</span>') && col('waiting').includes('color:var(--ok)'), 'ready is green');
assert.ok(col('waiting').includes('style="color:var(--bad)">blocked<'), 'blocked sits in Waiting, in red');
console.log('ok board');

// A click opens a transcript when a run is recorded, else the drawer
S.press('tasks-open', { 'data-tid': 'task-12' });
S.press('tasks-open', { 'data-tid': 'task-13' });
S.press('tasks-open', { 'data-tid': 'task-10' });
assert.deepEqual([...S.ctx.Studio.calls], ['log:run-12:task-12', 'task:task-13', 'log:run-10:task-10']);
console.log('ok card click');

// Dropped tasks stay, folded under the board
assert.ok(html.indexOf('Dropped tasks 1') > html.indexOf('class="board"'), 'fold under the board');
assert.ok(!col('done').includes('task-16'), 'not a card');
console.log('ok dropped fold');

// Tabs are remembered and open from a link
S.press('tasks-tab', { 'data-tab': 'worktrees' });
assert.equal(S.store['nativ-studio:tasks-tab'], 'worktrees', 'tab saved');
const L = setup();
run(L.ctx, "Studio.openTasksTab('flow')");
assert.equal(L.store['nativ-studio:tasks-tab'], 'flow', 'link saves the tab');
assert.deepEqual([...L.ctx.Studio.calls], ['tasks'], 'link goes to Tasks');
assert.match(L.paint(), /data-tab="flow" aria-pressed="true"/, 'link opens the tab');
console.log('ok tabs');

// Canvas values in the styles
const css = page.css;
assert.match(css, /\.tseg \{[^}]*border-radius: 12px/, 'tab bar radius');
assert.match(css, /\.tseg \.seg \{[^}]*min-height: 40px;[^}]*padding: 0 16px;[^}]*border-radius: 9px/, 'tab size');
assert.match(css, /repeat\(4, minmax\(190px, 1fr\)\)/, 'board grid');
assert.match(css, /\.col \{[^}]*padding: 12px;[^}]*background: var\(--surface-0\);[^}]*border-radius: 16px/, 'column');
assert.match(css, /\.tcard \{[^}]*gap: 8px;[^}]*padding: 12px;[^}]*border-radius: 12px/, 'card');
assert.ok(!css.includes('`'), 'no backtick');
console.log('ok canvas values');
