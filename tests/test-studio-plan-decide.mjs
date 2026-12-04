import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { startStudioServer } from '../dist/server/studio-server.js';
import { STUDIO_KEY_COOKIE, createStudioSession } from '../dist/server/studio-session.js';
import { pureScript, wrapPage } from '../dist/server/studio-ui/shell/pure.js';
import { homePage } from '../dist/server/studio-ui/pages/home/index.js';

// Home Confirm against the real decide route, plus the messages when it cannot save.
const task = (id, status) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status, verificationCommand: 'true',
});
function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plan-decide-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  const plan = {
    projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'now', status: 'in_progress', tasks: [task('t1', 'pending')] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  const changes = [{ id: 'pc-01', status: 'proposed', taskId: 't1', change: { notes: 'hi' },
    reason: 'r', createdAt: '2026-01-01T00:00:00.000Z' }];
  fs.writeFileSync(path.join(dir, '.ai', 'plan_changes.json'), JSON.stringify({ version: '1.0.0', changes }));
  return dir;
}

const human = createStudioSession();
const cwd = makeProject();
const studio = await startStudioServer({ port: 0, cwd, connections: { dev: null, prod: null }, human });
try {
  const key = new URL(human.launchUrl('http://127.0.0.1:1/')).searchParams.get('key');
  const cookie = `${STUDIO_KEY_COOKIE}=${key}`;
  const headers = { 'Content-Type': 'application/json', Cookie: cookie };
  const listed = await (await fetch(new URL('/api/pipeline/plan-changes', studio.url), { headers })).json();

  const ctx = vm.createContext({ Date, Math, JSON, Object, Array, String, Number, isNaN, isFinite, parseInt });
  vm.runInContext(pureScript, ctx);
  ctx.pipe = { planChanges: listed.changes, planUi: {}, session: { human: true } };
  ctx.toasts = [];
  ctx.toast = (m, k) => ctx.toasts.push([m, k]);
  ctx.fetchPipeline = () => Promise.resolve();
  ctx.postJson = async (p, body) => {
    const res = await fetch(new URL(p, studio.url), { method: 'POST', headers, body: JSON.stringify(body) });
    const out = await res.json();
    if (!res.ok || out.ok === false) throw new Error(out.error?.message || out.error || out.message);
    return out;
  };
  vm.runInContext(wrapPage(homePage.script), ctx);
  ctx.Studio.repaint = () => {};
  const actions = ctx.Studio.pages.home.actions;
  const el = (id) => ({ getAttribute: () => id });

  actions['home-plan-ask-approve'](el('pc-99'));
  actions['home-plan-confirm'](el('pc-99'));
  assert.match(ctx.toasts[0][0], /pc-99 is no longer waiting/);

  actions['home-plan-ask-approve'](el('pc-01'));
  actions['home-plan-confirm'](el('pc-01'));
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(ctx.toasts[1], ['pc-01 approved', 'ok']);
  const saved = JSON.parse(fs.readFileSync(path.join(cwd, '.ai', 'plan_changes.json'), 'utf8'));
  assert.equal(saved.changes[0].status, 'approved');

  // Deciding again is refused by the route and the row says so.
  ctx.pipe.planChanges = listed.changes;
  actions['home-plan-ask-approve'](el('pc-01'));
  actions['home-plan-confirm'](el('pc-01'));
  await new Promise((r) => setTimeout(r, 300));
  assert.match(ctx.toasts[2][0], /^pc-01 was not saved: /);
  console.log('ok - studio plan decide');
} finally {
  await studio.close();
  fs.rmSync(cwd, { recursive: true, force: true });
}
