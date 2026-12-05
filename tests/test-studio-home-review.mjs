import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, loadModel } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { homePage } from '../src/server/studio-ui/pages/home/index.ts';

// Run with `npx tsx tests/test-studio-home-review.mjs`: lesson, style, release and waiting rows.
console.log('--- Studio Home review rows ---');
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('  ok - ' + name); };

const held = { held: true };
const lesson = (id, review) => ({
  id, status: 'proposed', insight: 'Use the shared button', role: 'frontend', files: ['src/components/'],
  proposedBy: 'worker', seen: 's-' + id, review,
});
const change = (id, review) => ({
  id, status: 'proposed', taskId: 'task-1', change: { release: true }, reason: 'why', seen: 'h-' + id,
  check: { ok: true }, effects: { rewired: [] }, review,
});
const blocked = { id: 'task-41', title: 'Stuck task', status: 'blocked', attempt: 3, maxAttempts: 3,
  assignedSubagent: 'backend', dependencies: [], notes: 'Verification failed after 3 attempts: x' };

function home({ human = false, post } = {}) {
  const ctx = createStudio();
  const lessons = [lesson('l-1', held), lesson('l-2')];
  const changes = [change('pc-1', held), change('pc-2')];
  ctx.pipe = { planChanges: changes, lessons, planUi: {}, session: { human } };
  ctx.toasts = []; ctx.fetched = []; ctx.posts = [];
  ctx.toast = (m, k) => ctx.toasts.push(k ? [m, k] : [m]);
  ctx.copyText = () => {};
  ctx.fetchPipeline = (p) => { ctx.fetched.push(p); return Promise.resolve(); };
  ctx.postJson = (url, body) => { ctx.posts.push([url, body]); return post ? post() : Promise.resolve({ ok: true }); };
  loadModel(ctx, {
    milestones: [{ id: 'm1', name: 'M', tasks: [blocked] }], telemetry: { taskBreakdowns: [] }, runs: [],
    status: { styleDecisions: [{ rule: 'r1', title: 'T', count: 2, command: 'nativ style decide r1 nativ|codebase' }] },
    escalations: [], planChanges: changes, lessons, logTail: {},
  });
  vm.runInContext(wrapPage(homePage.script), ctx);
  const el = (id) => ({ getAttribute: () => id });
  return {
    ctx, act: (n, id) => ctx.Studio.right.actions[n](el(id)),
    html: () => {
      ctx.__env = { attention: [], providers: [], hasKey: human, now: 0, pending: {}, loaded: { attention: true },
        errors: {}, queue: { low: [], one: [], batch: null }, decisions: ctx.Studio.model.needsYou,
        planChanges: ctx.pipe.planChanges, lessons: ctx.pipe.lessons };
      return vm.runInContext('Studio.right.panel(__env)', ctx);
    },
  };
}

await test('needs-you holds only held rows; the rest wait for agent review', () => {
  const h = home().html();
  const q = h.slice(0, h.indexOf('data-sec="waiting"'));
  assert.match(q, /data-need="lesson:l-1"/);
  assert.match(q, /data-need="plan:pc-1"/);
  assert.match(q, /Blocked after 3 failed checks/);
  assert.doesNotMatch(q, /l-2|pc-2/);
  assert.match(h, /data-fact="needs-you">4</);
  assert.match(h, /Waiting for agent review \(2\)/);
  assert.match(h.slice(h.indexOf('data-sec="waiting"')), /pc-2[^]*l-2/);
});

await test('without a key rows offer a command, never nativ plan approve', () => {
  const h = home().html();
  assert.doesNotMatch(h, /nativ plan approve/);
  assert.match(h, /nativ studio/);
  assert.doesNotMatch(h, /Follow nativ/);
  assert.match(h, /home-copy-style/);
});

await test('with a key: lesson approve confirms then posts', async () => {
  const p = home({ human: true });
  assert.match(p.html(), /Follow nativ/);
  assert.match(p.html(), /Follow codebase/);
  p.act('home-lesson-ask-approve', 'l-1');
  assert.match(p.html(), /Approve l-1\?/);
  p.act('home-lesson-confirm', 'l-1');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(p.ctx.posts[0])), ['/api/pipeline/learnings/decide',
    { id: 'l-1', decision: 'approve', seen: 's-l-1' }]);
  assert.deepEqual(JSON.parse(JSON.stringify(p.ctx.toasts[0])), ['l-1 approved', 'ok']);
});

await test('release confirms with its wording and posts the task id', async () => {
  const p = home({ human: true });
  p.act('home-release-ask', 'task-41');
  assert.match(p.html(), /Release task-41\? It gets three new attempts\./);
  p.act('home-release-confirm', 'task-41');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(p.ctx.posts[0])), ['/api/pipeline/tasks/release', { taskId: 'task-41' }]);
});

await test('a failed decision keeps the row and toasts the reason', async () => {
  const p = home({ human: true, post: () => Promise.reject(new Error('Stale')) });
  p.act('home-lesson-ask-reject', 'l-1');
  p.act('home-lesson-confirm', 'l-1');
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(JSON.parse(JSON.stringify(p.ctx.toasts[0])), ['Stale']);
  assert.match(p.html(), /data-need="lesson:l-1"/);
});

await test('style buttons post the rule and choice; decisionCard is exported', async () => {
  const p = home({ human: true });
  p.act('home-style-codebase', 'r1');
  assert.deepEqual(JSON.parse(JSON.stringify(p.ctx.posts[0])), ['/api/pipeline/style/decide', { rule: 'r1', follow: 'codebase' }]);
  assert.equal(typeof p.ctx.Studio.right.decisionCard, 'function');
});

console.log(`\n${passed} passed`);
