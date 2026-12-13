// Studio inbox routes: keyed send, read back with delivery state.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startStudioServer } from '../dist/server/studio-server.js';
import { STUDIO_KEY_COOKIE, createStudioSession } from '../dist/server/studio-session.js';
import { markDelivered } from '../dist/core/inbox.js';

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

const URL_PATH = '/api/pipeline/inbox';
console.log('studio inbox routes');

await test('POST without the key is 403', async () => {
  await withStudio(async (studio) => {
    const r = await request(studio.url, 'POST', URL_PATH, { body: { agent: 'worker', text: 'hi' } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'HUMAN_KEY_REQUIRED');
  });
});

await test('a keyed message waits, then shows as delivered', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const sent = await request(studio.url, 'POST', URL_PATH, {
      cookie, body: { agent: 'worker', text: 'use tabs' },
    });
    assert.equal(sent.status, 200);
    const waiting = await request(studio.url, 'GET', `${URL_PATH}?agent=worker`);
    assert.equal(waiting.body.messages.length, 1);
    assert.equal(waiting.body.messages[0].deliveredAt, null);
    markDelivered(cwd, 'worker', sent.body.message.id, 3, 'hook');
    const done = await request(studio.url, 'GET', `${URL_PATH}?agent=worker`);
    assert.equal(done.body.messages[0].deliveredStep, 3);
    assert.equal(done.body.messages[0].via, 'hook');
    assert.equal(done.body.agentStep, 3);
  });
});

await test('bad input is a VALIDATION_ERROR', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const noText = await request(studio.url, 'POST', URL_PATH, { cookie, body: { agent: 'worker', text: '' } });
    assert.equal(noText.status, 400);
    const long = await request(studio.url, 'POST', URL_PATH, {
      cookie, body: { agent: 'worker', text: 'x'.repeat(2001) },
    });
    assert.equal(long.body.code, 'VALIDATION_ERROR');
    const noAgent = await request(studio.url, 'GET', URL_PATH);
    assert.equal(noAgent.status, 400);
  });
});

await test('other methods are 405', async () => {
  await withStudio(async (studio) => {
    const r = await request(studio.url, 'DELETE', URL_PATH);
    assert.equal(r.status, 405);
  });
});

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
