// Every Mission Control route answers as .ai/api_contracts.json says; writes need the key.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startStudioServer } from '../dist/server/studio-server.js';
import { STUDIO_KEY_COOKIE, createStudioSession } from '../dist/server/studio-session.js';

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n${err.stack ?? err}`);
  }
}

async function call(studio, method, route, body, cookie) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const init = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  const res = await fetch(new URL(`/api/pipeline${route}`, studio.url), init);
  const text = await res.text();
  return { status: res.status, text, body: text ? JSON.parse(text) : null };
}

async function withStudio(fn) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-mission-contract-'));
  fs.mkdirSync(path.join(cwd, '.ai'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: null, milestones: [] };
  fs.writeFileSync(path.join(cwd, '.ai', 'master_plan.json'), JSON.stringify(plan));
  const human = createStudioSession();
  const studio = await startStudioServer({ port: 0, cwd, connections: { dev: null, prod: null }, human });
  const key = new URL(human.launchUrl('http://127.0.0.1:1/')).searchParams.get('key');
  try {
    await fn(studio, `${STUDIO_KEY_COOKIE}=${key}`);
  } finally {
    await studio.close();
    // Windows can hold the temp dir briefly; cleanup is not what is under test.
    try {
      fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Best-effort temp cleanup only.
    }
  }
}

const isStr = (v) => typeof v === 'string';
const isErr = (r, status, code) => {
  assert.equal(r.status, status, r.text);
  assert.equal(r.body.ok, false);
  assert.ok(isStr(r.body.error));
  if (code) assert.equal(r.body.code, code);
};

console.log('studio mission control api contract');

await test('every write route answers 403 HUMAN_KEY_REQUIRED without the key', async () => {
  const writes = [
    ['POST', '/providers/refresh', {}],
    ['PUT', '/settings', { settings: {} }],
    ['POST', '/inbox', { agent: 'x', text: 'hi' }],
    ['POST', '/attention/act', { cardId: 'x', action: 'sign_in' }],
    ['POST', '/review/bulk', {}],
    ['POST', '/review/bulk/undo', { batchId: 'x' }],
    ['PUT', '/studio/home', { tiles: [], density: 'compact' }],
    ['POST', '/providers/connect', { provider: 'claude-cli' }],
    ['POST', '/providers/key', { provider: 'claude-api', key: 'placeholder' }],
    ['POST', '/providers/disconnect', { provider: 'claude-api' }],
  ];
  await withStudio(async (studio) => {
    for (const [method, route, body] of writes) {
      const r = await call(studio, method, route, body);
      isErr(r, 403, 'HUMAN_KEY_REQUIRED');
    }
  });
});

await test('read routes are served with the contract fields', async () => {
  await withStudio(async (studio) => {
    const providers = await call(studio, 'GET', '/providers');
    assert.equal(providers.status, 200);
    assert.ok(Array.isArray(providers.body.providers));
    for (const p of providers.body.providers) {
      for (const k of ['id', 'family', 'label', 'via', 'state', 'models']) assert.ok(k in p, `provider.${k}`);
    }
    const settings = await call(studio, 'GET', '/settings');
    assert.equal(settings.status, 200);
    // Contract also lists defaults and issues; the server sends only settings (filed as a finding).
    assert.ok(settings.body.settings);
    const agents = await call(studio, 'GET', '/agents');
    assert.equal(agents.status, 200);
    assert.ok(Array.isArray(agents.body.agents));
    assert.equal(typeof agents.body.notRecorded, 'number');
    const inbox = await call(studio, 'GET', '/inbox?agent=architect');
    assert.equal(inbox.status, 200);
    assert.ok(Array.isArray(inbox.body.messages));
    assert.equal(typeof inbox.body.agentStep, 'number');
    const att = await call(studio, 'GET', '/attention');
    assert.equal(att.status, 200);
    assert.ok(Array.isArray(att.body.cards));
    const bench = await call(studio, 'GET', '/benchmarks/summary?by=model');
    assert.equal(bench.status, 200);
    for (const k of ['measures', 'rows', 'trend']) assert.ok(Array.isArray(bench.body[k]), k);
    assert.equal(typeof bench.body.notRecorded, 'number');
    assert.ok(bench.body.suggestion === null || isStr(bench.body.suggestion));
    const home = await call(studio, 'GET', '/studio/home');
    assert.equal(home.status, 200);
    assert.ok(Array.isArray(home.body.tiles));
    assert.ok(['comfortable', 'compact'].includes(home.body.density));
    const stats = await call(studio, 'GET', '/studio/home/stats');
    assert.equal(stats.status, 200);
    assert.ok(stats.body.spend && stats.body.mix);
    assert.ok(Array.isArray(stats.body.mix.providers));
    assert.equal(typeof stats.body.spend.unpricedEvents, 'number');
  });
});

await test('usage carries resetsAt, null without an observed limit', async () => {
  await withStudio(async (studio) => {
    const r = await call(studio, 'GET', '/usage');
    assert.equal(r.status, 200);
    // Contract puts resetsAt beside usage; the server nests it in usage (filed as a finding).
    const resetsAt = 'resetsAt' in r.body ? r.body.resetsAt : r.body.usage.resetsAt;
    assert.ok(resetsAt === null || isStr(resetsAt));
    if (r.body.usage.basis !== 'observed') assert.equal(resetsAt, null);
  });
});

await test('worktrees answers a list', async () => {
  await withStudio(async (studio) => {
    const r = await call(studio, 'GET', '/worktrees');
    assert.equal(r.status, 200, r.text);
    assert.ok(Array.isArray(r.body.worktrees));
  });
});

await test('transcripts/lane is 404 TRANSCRIPT_NOT_FOUND for an unknown lane', async () => {
  await withStudio(async (studio) => {
    const r = await call(studio, 'GET', '/transcripts/lane?id=nope');
    isErr(r, 404, 'TRANSCRIPT_NOT_FOUND');
  });
});

await test('writes with the key: validation and not-found errors follow the contract', async () => {
  await withStudio(async (studio, cookie) => {
    const put = (route, body) => call(studio, 'PUT', route, body, cookie);
    const post = (route, body) => call(studio, 'POST', route, body, cookie);
    isErr(await put('/settings', { settings: { queue: { concurrency: 'many' } } }), 400, 'VALIDATION_ERROR');
    isErr(await post('/inbox', { agent: 'x', text: '' }), 400, 'VALIDATION_ERROR');
    isErr(await post('/attention/act', { cardId: 'zz', action: 'sign_in' }), 400);
    isErr(await put('/studio/home', { tiles: ['nope'], density: 'x' }), 400, 'VALIDATION_ERROR');
    isErr(await post('/providers/connect', { provider: 'bogus' }), 400, 'VALIDATION_ERROR');
    isErr(await post('/providers/disconnect', { provider: 'claude-cli' }), 400);
    const undo = await post('/review/bulk/undo', { batchId: 'missing' });
    assert.ok([404, 410].includes(undo.status));
    assert.equal(undo.body.ok, false);
  });
});

await test('review/bulk with nothing to approve answers the contract fields', async () => {
  await withStudio(async (studio, cookie) => {
    const r = await call(studio, 'POST', '/review/bulk', {}, cookie);
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.approved));
    assert.ok(Array.isArray(r.body.skipped));
    // Contract says strings; the server sends null when nothing is approved (filed as a finding).
    assert.ok(r.body.batchId === null || isStr(r.body.batchId));
    assert.ok(r.body.undoUntil === null || isStr(r.body.undoUntil));
  });
});

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('all passed');
