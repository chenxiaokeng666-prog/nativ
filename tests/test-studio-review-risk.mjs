// Studio Review "Code to review": the risk route and the page group. Run with `npx tsx`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { reviewScript } from '../src/server/studio-ui/pages/review/script.ts';
import { handleRisk } from '../src/server/routes/risk-routes.ts';
import { startStudioServer } from '../src/server/studio-server.ts';
import { runTaskStart } from '../dist/commands/task.js';

console.log('--- Studio Review: code to review, ranked by risk ---');

const dirs = [];
const sh = (dir, cmd) => execSync(cmd, { cwd: dir, stdio: 'pipe' }).toString();
function write(dir, rel, text) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
}

async function project({ active = 'm1' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-studio-risk-'));
  dirs.push(dir);
  write(dir, 'src/api.ts', 'export const api = 1;\n');
  write(dir, 'src/auth/login.ts', 'export const login = 1;\n');
  sh(dir, 'git init -q -b main && git config user.email t@t && git config user.name t && git add -A && git commit -qm init');
  const task = {
    id: 't1', title: 'API', description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: ['src/api.ts'],
    status: 'pending', verificationCommand: 'node -e 0',
  };
  const plan = {
    version: '1.0.0', projectName: 'rk', lastUpdated: new Date().toISOString(), overallStatus: 'in_progress',
    activeMilestoneId: active, milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
  };
  write(dir, '.ai/master_plan.json', JSON.stringify(plan, null, 2));
  if (active) {
    const logs = [console.log, console.error];
    console.log = () => {};
    console.error = () => {};
    try { await runTaskStart('t1', dir); } finally { [console.log, console.error] = logs; }
  }
  write(dir, 'src/api.ts', 'export const api = 2;\n');
  write(dir, 'src/auth/login.ts', 'export const login = 2;\n');
  return dir;
}

const savedAgent = process.env.NATIV_AGENT_ID;
process.env.NATIV_AGENT_ID = 'agent-studio-risk';

try {
  // The route ranks the active milestone by default, takes ids and validates its input
  {
    const dir = await project();
    const body = await handleRisk(dir, new URLSearchParams());
    assert.deepEqual(body.ids, ['m1'], 'defaults to the active milestone');
    assert.equal(body.version, 1);
    assert.deepEqual(body.tasks, [{ id: 't1', title: 'API', status: 'in_progress' }]);
    assert.deepEqual(body.files.map((f) => f.path), ['src/auth/login.ts', 'src/api.ts']);
    assert.equal(body.files[0].level, 'high', 'outside scope + security area + no test');
    assert.equal(body.note, null);
    assert.deepEqual((await handleRisk(dir, new URLSearchParams('ids=t1'))).ids, ['t1']);

    await assert.rejects(() => handleRisk(dir, new URLSearchParams('ids=nope')),
      (e) => e.status === 400 && /neither a task nor a milestone/.test(e.message));
    await assert.rejects(() => handleRisk(dir, new URLSearchParams('ids=a%20b')), (e) => e.code === 'VALIDATION_ERROR');
    await assert.rejects(() => handleRisk(dir, new URLSearchParams('base=--output=x')), (e) => e.code === 'VALIDATION_ERROR');
    await assert.rejects(() => handleRisk(dir, new URLSearchParams('ids=t1&base=no-such-ref')), (e) => e.code === 'BAD_BASE');

    const idle = await project({ active: null });
    const none = await handleRisk(idle, new URLSearchParams());
    assert.deepEqual({ ids: none.ids, files: none.files }, { ids: [], files: [] });
    assert.match(none.note, /No active milestone/);

    const handle = await startStudioServer({ port: 0, cwd: dir, connections: { dev: null, prod: null } });
    try {
      const res = await fetch(`${handle.url}/api/pipeline/risk?ids=t1`);
      assert.equal(res.status, 200);
      assert.equal((await res.json()).files[0].path, 'src/auth/login.ts');
      const bad = await fetch(`${handle.url}/api/pipeline/risk?ids=nope`);
      assert.equal(bad.status, 400);
    } finally {
      await handle.close();
    }
    console.log('ok the route ranks the active milestone, takes ids and validates input');
  }

  // The page group
  const file = (p, level, score, extra = {}) => ({
    path: p, level, score, tasks: ['t1'], added: 3, removed: 1,
    reasons: [{ code: 'security', weight: 3, text: 'Security-sensitive area' }], ...extra,
  });
  const body = {
    version: 1, ids: ['m1'], base: null, tasks: [{ id: 't1', title: 'API', status: 'completed' }],
    summary: { high: 1, medium: 1, low: 1 }, note: null, generatedAt: '',
    files: [
      file('src/auth/login.ts', 'high', 11, { reasons: [
        { code: 'outside_scope', weight: 3, text: "Outside t1's target files" },
        { code: 'finding', weight: 3, text: 'Verifier finding f-9: medium defect' },
        { code: 'security', weight: 3, text: 'Security <area>' },
        { code: 'no_test', weight: 1, text: 'No test file changed with it' }] }),
      file('src/api.ts', 'medium', 3),
      file('README.md', 'low', 0, { reasons: [], tasks: [] }),
    ],
  };

  function load({ reply = () => Promise.resolve(body) } = {}) {
    const ctx = createStudio();
    ctx.calls = [];
    ctx.opened = [];
    ctx.reply = reply;
    run(ctx, `var pipe = { session: { human: true }, digest: { entries: [], unread: 0 }, lessons: [], planChanges: [],
      escalations: [], errors: { digest: null }, loaded: {} };
      var fetchPipeline = function () { return Promise.resolve(); }; Studio.repaint = function () {};
      var errorCard = function (w, m) { return m; };
      var toast = function () {};
      var postJson = function () { return Promise.resolve({ ok: true }); };
      var api = function (u) { calls.push(u); return reply(u); };
      var openConsole = function (id, quiet, tab) { opened.push([id, tab]); };
      Studio.reviewQueue = { low: [], one: [], count: 0, batch: null, markAllGood: function () {}, undo: function () {} };`);
    run(ctx, wrapPage(pages.find((p) => p.id === 'review').script));
    return { ctx, page: ctx.Studio.pages.review };
  }
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const el = (attrs) => ({ getAttribute: (k) => attrs[k] ?? null });

  assert.ok(!reviewScript.includes('`') && !reviewScript.includes('${'), 'no template literals in the page script');
  {
    const s = load();
    let html = s.page.render();
    assert.ok(!html.includes('data-group="risk"'), 'no group before the ranking arrives');
    s.page.onShow();
    assert.deepEqual(s.ctx.calls, ['/api/pipeline/risk']);
    await tick();
    html = s.page.render();
    assert.ok(html.indexOf('data-group="risk"') < html.indexOf('data-group="low"'), 'code to review leads');
    assert.ok(html.includes('Code to review · 2 · 1 high, 1 medium'));
    assert.ok(html.includes('Changed files in m1, riskiest first'));
    assert.ok(html.indexOf('src/auth/login.ts') < html.indexOf('src/api.ts'), 'riskiest first');
    assert.ok(html.includes('High · 11') && html.includes('Medium · 3'));
    assert.ok(html.includes('+3</span> <span class="rk-del">-1'));
    assert.ok(!html.includes('README.md'), 'low-risk files fold away');
    assert.ok(html.includes('Show 1 low-risk file'));
    assert.ok(html.includes("Outside t1&#39;s target files") && !html.includes('Security &lt;area&gt;'), 'two reasons until expanded');
    assert.ok(html.includes('2 more reasons'));
    assert.ok(!html.includes(' data-task='), 'the Diff button does not open the task drawer');

    s.page.actions['rk-reasons'](el({ 'data-path': 'src/auth/login.ts' }));
    html = s.page.render();
    assert.ok(html.includes('Security &lt;area&gt;') && html.includes('Show fewer'), 'reasons expand and are escaped');

    s.page.actions['rk-low']();
    html = s.page.render();
    assert.ok(html.includes('README.md') && html.includes('no listed task') && html.includes('Hide 1 low-risk file'));

    s.page.actions['rk-diff'](el({ 'data-rk-task': 't1' }));
    assert.deepEqual(s.ctx.opened.map((x) => [...x]), [['t1', 'diff']], 'Diff opens the task diff in the inspector');

    s.page.actions['rk-refresh']();
    assert.equal(s.ctx.calls.length, 2);
    assert.ok(s.page.render().includes('Ranking…'), 'refresh shows progress');
    await tick();
    console.log('ok the group lists flagged files first, folds low ones and opens diffs');
  }

  {
    const failing = load({ reply: () => Promise.reject(new Error('git is missing')) });
    failing.page.onShow();
    await tick();
    assert.ok(failing.page.render().includes('Could not rank the changed files: git is missing'));

    const empty = load({ reply: () => Promise.resolve({ ...body, files: [], summary: { high: 0, medium: 0, low: 0 } }) });
    empty.page.onShow();
    await tick();
    assert.ok(!empty.page.render().includes('data-group="risk"'), 'nothing to rank shows no group');

    const calm = load({ reply: () => Promise.resolve({ ...body, files: [body.files[2]], summary: { high: 0, medium: 0, low: 1 } }) });
    calm.page.onShow();
    await tick();
    assert.ok(calm.page.render().includes('No high or medium risk files.'));
    console.log('ok errors, empty rankings and all-low rankings');
  }

  console.log('Studio review risk tests passed.');
} finally {
  if (savedAgent === undefined) delete process.env.NATIV_AGENT_ID;
  else process.env.NATIV_AGENT_ID = savedAgent;
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
