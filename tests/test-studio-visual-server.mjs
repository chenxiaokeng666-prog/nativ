// Checks the canvas-check server module only: no browser and no nativ are started.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadAnswers, startVisualServer } from '../scripts/studio-visual/server.mjs';

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`ok - ${name}`); };

const answers = await loadAnswers('home');
const logged = [];
const realLog = console.log;
console.log = (...a) => logged.push(a.join(' '));
const server = await startVisualServer({ html: '<html>studio</html>', answers });
console.log = realLog;
const get = (p) => fetch(`${server.origin}${p}`);

try {
  await check('serves only on 127.0.0.1', () => assert.match(server.origin, /^http:\/\/127\.0\.0\.1:\d+$/));
  await check('serves the page', async () => assert.equal(await (await get('/')).text(), '<html>studio</html>'));
  await check('answers contract routes', async () => {
    const stats = await (await get('/api/pipeline/studio/home/stats')).json();
    assert.equal(stats.spend.days.length, 7);
    const agents = await (await get('/api/pipeline/agents')).json();
    assert.ok(agents.agents.every((a) => typeof a.stats.runs === 'number'));
    const bench = await (await get('/api/pipeline/benchmarks/summary')).json();
    assert.ok(bench.measures.every((m) => 'checked' in m && 'needed' in m));
  });
  await check('answers carry the canvas sample values and real shapes', async () => {
    const json = async (p) => (await get(p)).json();
    const home = await json('/api/pipeline/studio/home');
    assert.ok(home.tiles.length > 0);
    const bench = await json('/api/pipeline/benchmarks/summary');
    assert.deepEqual(bench.measures.map((m) => m.id),
      ['firstTryRate', 'fixAttempts', 'minutesToVerified', 'scopeViolations']);
    assert.equal(bench.measures[0].value, 0.88);
    assert.equal(bench.measures[0].last, 0.81);
    assert.equal(bench.notRecorded, 28);
    assert.equal((await json('/api/pipeline/benchmarks/summary?by=role')).rows[0].label, 'Worker');
    const ids = (await json('/api/pipeline/providers')).providers.map((p) => p.id);
    assert.ok(ids.includes('claude-cli') && ids.includes('codex-cli') && ids.includes('gemini-cli'));
    const plan = await json('/api/pipeline/tasks');
    const m30 = plan.milestones.find((m) => m.id === 'm30');
    assert.equal(m30.name, 'Autonomous office');
    assert.equal(m30.tasks.length, 9);
    const count = (s) => m30.tasks.filter((t) => t.status === s).length;
    assert.deepEqual([count('completed'), count('in_progress'), count('pending')], [3, 2, 4]);
    const agents = (await json('/api/pipeline/agents')).agents;
    assert.deepEqual(agents.slice(0, 4).map((a) => a.taskId), ['task-241', 'task-240', null, null]);
    const usage = await json('/api/pipeline/usage');
    assert.equal(usage.usage.share, 0.62);
    assert.equal(Math.round((Date.parse(usage.resetsAt) - Date.parse('2026-10-04T15:45:00Z')) / 60_000), 130);
    const stats = await json('/api/pipeline/studio/home/stats');
    const top = stats.spend.days.reduce((a, d) => (d.usd > a.usd ? d : a));
    assert.equal(new Date(top.day).getUTCDay(), 4);
    assert.deepEqual(stats.mix.providers.map((p) => p.steps), [58, 27, 15]);
    assert.equal((await json('/api/pipeline/attention')).cards.length, 2);
    assert.equal((await json('/api/pipeline/learnings')).learnings.length, 4);
    assert.equal((await json('/api/pipeline/plan-changes')).changes.length, 2);
    assert.equal((await json('/api/pipeline/session')).human, true);
    assert.equal((await json('/api/pipeline/settings')).issues.length, 1);
    assert.equal((await json('/api/pipeline/inbox?agent=worker-241')).messages.length, 1);
  });
  await check('answers a route with a query string', async () => {
    assert.equal((await get('/api/pipeline/escalations?status=pending_review')).status, 200);
  });
  await check('prints an unanswered route once and gives 404', async () => {
    console.log = (...a) => logged.push(a.join(' '));
    const first = await get('/api/pipeline/nothing');
    await get('/api/pipeline/nothing');
    console.log = realLog;
    assert.equal(first.status, 404);
    assert.equal(logged.filter((l) => l.includes('/api/pipeline/nothing')).length, 1);
    assert.deepEqual([...server.missing], ['/api/pipeline/nothing']);
  });
  await check('serves the bundled fonts and refuses others', async () => {
    const font = await get('/fonts/inter-latin-variable.woff2');
    assert.equal(font.status, 200);
    assert.equal(font.headers.get('content-type'), 'font/woff2');
    assert.equal((await get('/fonts/other.woff2')).status, 404);
  });
  await check('keeps the event stream open and sends a heartbeat', async () => {
    const res = await get('/api/events');
    assert.equal(res.headers.get('content-type'), 'text/event-stream');
    const reader = res.body.getReader();
    const { value } = await reader.read();
    assert.match(new TextDecoder().decode(value), /heartbeat/);
    await reader.cancel();
  });
  await check('serves extra pages', async () => {
    server.pages.set('/canvas.html', '<p>canvas</p>');
    assert.equal(await (await get('/canvas.html')).text(), '<p>canvas</p>');
  });
  await check('merges a screen file over the base answers', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-fixtures-'));
    try {
      fs.mkdirSync(path.join(dir, 'screens'));
      fs.copyFileSync(new URL('./fixtures/studio-canvas/base.mjs', import.meta.url), path.join(dir, 'base.mjs'));
      fs.writeFileSync(path.join(dir, 'screens', 'demo.mjs'),
        "export default { '/api/pipeline/inbox': { ok: true, messages: [], agentStep: 9 } };\n");
      const merged = await loadAnswers('demo', dir);
      assert.equal(merged['/api/pipeline/inbox'].agentStep, 9);
      assert.ok(merged['/api/pipeline/status']);
      const baseOnly = await loadAnswers('nothing-here', dir);
      assert.equal(typeof baseOnly['/api/pipeline/inbox'], 'function');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
} finally {
  await server.close();
}
console.log(`${passed} checks passed`);
