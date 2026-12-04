// Studio attention routes: list cards, keyed owner actions.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startStudioServer } from '../dist/server/studio-server.js';
import { STUDIO_KEY_COOKIE, createStudioSession } from '../dist/server/studio-session.js';
import { handleAttentionAct } from '../dist/server/routes/attention-routes.js';
import { listCards, raiseCard } from '../dist/core/attention.js';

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

async function withStudio(fn) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-inbox-api-'));
  fs.mkdirSync(path.join(cwd, '.ai'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: null, milestones: [] };
  fs.writeFileSync(path.join(cwd, '.ai', 'master_plan.json'), JSON.stringify(plan));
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

const BASE = '/api/pipeline/attention';
console.log('studio attention routes');

await test('GET lists open cards', async () => {
  await withStudio(async (studio, cwd) => {
    raiseCard(cwd, { kind: 'provider_auth', provider: 'claude-cli', message: 'm', actions: [], roles: ['worker'] });
    const res = await request(studio.url, 'GET', BASE);
    assert.equal(res.status, 200);
    assert.equal(res.body.cards.length, 1);
  });
});

await test('act without the key is 403', async () => {
  await withStudio(async (studio, cwd) => {
    const card = raiseCard(cwd, { kind: 'provider_auth', provider: 'claude-cli', message: 'm', actions: [] });
    const res = await request(studio.url, 'POST', BASE + '/act', { body: { cardId: card.id, action: 'sign_in' } });
    assert.equal(res.status, 403);
  });
});

await test('unknown card is 400 CARD_NOT_FOUND', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const res = await request(studio.url, 'POST', BASE + '/act', { cookie, body: { cardId: 'nope', action: 'sign_in' } });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'CARD_NOT_FOUND');
  });
});

await test('sign_in keeps the card open', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const card = raiseCard(cwd, { kind: 'provider_auth', provider: 'claude-cli', message: 'm', actions: [] });
    const res = await request(studio.url, 'POST', BASE + '/act', { cookie, body: { cardId: card.id, action: 'sign_in' } });
    assert.equal(res.status, 200);
    assert.match(res.body.message, /claude/);
    assert.equal(listCards(cwd).length, 1);
  });
});

await test('move_provider changes only the named roles and resolves', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const card = raiseCard(cwd, {
      kind: 'provider_auth', provider: 'claude-cli', message: 'm', actions: [], roles: ['worker'], taskIds: ['t1'],
    });
    const body = { cardId: card.id, action: 'move_provider', provider: 'codex-cli' };
    // The route has no deps hook over HTTP: call it with codex reported as connected.
    const spawn = async () => ({ code: 0, stdout: '', stderr: '', notFound: false, timedOut: false });
    const connected = { hasBinary: () => true, spawn, env: {}, readOnly: true };
    const res = await handleAttentionAct(cwd, body, { resume: async () => ({}) }, connected);
    assert.equal(res.ok, true);
    const cfg = JSON.parse(fs.readFileSync(path.join(cwd, '.nativ', 'config.json'), 'utf8'));
    assert.equal(cfg.roles.worker.provider, 'codex-cli');
    assert.equal(cfg.roles.verifier, undefined);
    assert.equal(listCards(cwd).length, 0);
  });
});

await test('move_provider needs a known provider', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const card = raiseCard(cwd, { kind: 'provider_auth', provider: 'claude-cli', message: 'm', actions: [], roles: ['worker'] });
    const body = { cardId: card.id, action: 'move_provider', provider: 'nope' };
    const res = await request(studio.url, 'POST', BASE + '/act', { cookie, body });
    assert.equal(res.status, 400);
  });
});

if (failures > 0) process.exit(1);
