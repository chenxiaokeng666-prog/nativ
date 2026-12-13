// Studio providers and settings routes; provider state is pre-cached so nothing is spawned.
import fs from 'node:fs';
import http from 'node:http';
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

function request(baseUrl, method, pathname, { body, cookie } = {}) {
  const url = new URL(pathname, baseUrl);
  const data = body === undefined ? null : JSON.stringify(body);
  const headers = {};
  if (data) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
    req.end(data ?? undefined);
  });
}

const IDS = ['claude-cli', 'claude-api', 'codex-cli', 'openai-api', 'gemini-cli', 'gemini-api', 'antigravity-cli'];

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-settings-api-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: null, milestones: [] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  const checkedAt = new Date().toISOString();
  const state = {};
  const models = {};
  for (const id of IDS) {
    const ok = id === 'claude-cli';
    state[id] = {
      id, state: ok ? 'connected' : 'signed-out', via: ok ? 'subscription' : null, expiresAt: null, checkedAt,
    };
    models[id] = { fetchedAt: checkedAt, models: [{ id: `${id}-m`, label: 'M', efforts: null, tier: 1 }] };
  }
  fs.writeFileSync(path.join(dir, '.nativ', 'provider-state.json'), JSON.stringify(state));
  fs.writeFileSync(path.join(dir, '.nativ', 'models-cache.json'), JSON.stringify(models));
  return dir;
}

async function withStudio(fn) {
  const cwd = makeProject();
  const human = createStudioSession();
  const studio = await startStudioServer({ port: 0, cwd, connections: { dev: null, prod: null }, human });
  const key = new URL(human.launchUrl('http://127.0.0.1:1/')).searchParams.get('key');
  try {
    await fn(studio, cwd, `${STUDIO_KEY_COOKIE}=${key}`);
  } finally {
    await studio.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

console.log('studio settings routes');

await test('writes refuse a request without the key', async () => {
  await withStudio(async (studio) => {
    const put = await request(studio.url, 'PUT', '/api/pipeline/settings', { body: { settings: {} } });
    assert.equal(put.status, 403);
    assert.equal(put.body.code, 'HUMAN_KEY_REQUIRED');
    const post = await request(studio.url, 'POST', '/api/pipeline/providers/refresh', { body: {} });
    assert.equal(post.status, 403);
    assert.equal(post.body.code, 'HUMAN_KEY_REQUIRED');
  });
});

await test('providers list states and models', async () => {
  await withStudio(async (studio) => {
    const r = await request(studio.url, 'GET', '/api/pipeline/providers');
    assert.equal(r.status, 200);
    assert.equal(r.body.providers.length, IDS.length);
    const claude = r.body.providers.find((p) => p.id === 'claude-cli');
    assert.equal(claude.state, 'connected');
    assert.equal(claude.models[0].locked, false);
    const codex = r.body.providers.find((p) => p.id === 'codex-cli');
    assert.equal(codex.state, 'signed-out');
    assert.equal(codex.models[0].locked, true);
  });
});

await test('a valid keyed save is written and read back', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const r = await request(studio.url, 'PUT', '/api/pipeline/settings', {
      cookie, body: { settings: { queue: { concurrency: 2 } } },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.settings.queue.concurrency, 2);
    const got = await request(studio.url, 'GET', '/api/pipeline/settings');
    assert.equal(got.body.settings.queue.concurrency, 2);
  });
});

await test('an invalid value is a VALIDATION_ERROR naming the key', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const r = await request(studio.url, 'PUT', '/api/pipeline/settings', {
      cookie, body: { settings: { queue: { concurrency: 'x' } } },
    });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'VALIDATION_ERROR');
    assert.match(r.body.error, /queue/);
  });
});

await test('a locked model is refused with issues and nothing is saved', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const r = await request(studio.url, 'PUT', '/api/pipeline/settings', {
      cookie, body: { settings: { queue: { concurrency: 3 }, roles: { worker: { provider: 'codex-cli', model: 'x' } } } },
    });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'LOCKED_MODEL');
    assert.equal(r.body.issues[0].role, 'worker');
    const got = await request(studio.url, 'GET', '/api/pipeline/settings');
    assert.notEqual(got.body.settings.queue.concurrency, 3);
    assert.equal(got.body.settings.roles.worker.provider, 'claude-cli');
  });
});

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('all passed');
