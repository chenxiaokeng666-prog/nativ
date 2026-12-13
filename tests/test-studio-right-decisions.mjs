import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel, renderPage } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-right-decisions.mjs`: held decisions are cards in the right panel.
console.log('--- Studio right panel decisions ---');
const task = (id, status, extra = {}) => ({
  id, title: 'T ' + id, status, assignedSubagent: 'backend', dependencies: [], ...extra,
});
const change = { id: 'pc-1', status: 'proposed', taskId: 'task-1', change: { release: true }, reason: 'why',
  seen: 'h', check: { ok: true }, effects: { rewired: [] }, review: { held: true } };
const api = {
  milestones: [{ id: 'm1', name: 'M', tasks: [task('task-1', 'pending'), task('task-2', 'blocked')] }],
  telemetry: { taskBreakdowns: [] }, runs: [], logTail: {},
  status: { styleDecisions: [{ rule: 'r1', title: 'T', count: 1, command: 'nativ style decide r1 nativ|codebase' }] },
  escalations: [{ id: 'e1', taskId: 'task-2', status: 'pending_review', reason: 'Which table?' }],
  planChanges: [change],
};

function panel(human, extra = {}) {
  const ctx = createStudio();
  ctx.pipe = { planUi: {}, session: { human }, planChanges: [change], lessons: [] };
  loadModel(ctx, api);
  ctx.__env = { attention: [], providers: [], hasKey: human, now: 0, pending: {}, loaded: { attention: true },
    errors: {}, queue: { low: [], one: [], batch: null }, decisions: ctx.Studio.model.needsYou,
    planChanges: [change], lessons: [], ...extra };
  return vm.runInContext('Studio.right.panel(__env)', ctx);
}

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('  ok - ' + name); };

await test('every held decision is a card and the pill counts them', () => {
  const html = panel(true);
  assert.equal((html.match(/class="needs-card decision"/g) || []).length, 3);
  assert.match(html, /data-fact="needs-you">3</);
  assert.match(html, /data-need="plan:pc-1"/);
  assert.match(html, /data-need="style:r1"/);
  assert.match(html, /Paused after 3 attempts\./);
});

await test('cards keep the same actions, with or without a key', () => {
  assert.match(panel(true), /data-act="home-plan-ask-approve" data-id="pc-1">Approve/);
  assert.match(panel(true), /data-act="home-ask" data-id="task-2"/);
  const none = panel(false);
  assert.match(none, /Open Studio from your terminal to decide here\./);
  assert.doesNotMatch(none, /home-plan-ask-approve/);
});

await test('Home no longer lists the decisions', () => {
  const home = renderPage('home', api);
  assert.doesNotMatch(home, /data-sec="decisions"|data-need=|Human Decision Required/);
});

await test('no decisions leaves the empty sentence', () => {
  assert.match(panel(true, { decisions: [] }), /Nothing needs you\./);
});

console.log(`\n${passed} passed`);
