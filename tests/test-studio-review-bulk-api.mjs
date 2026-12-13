// Studio bulk review routes.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startStudioServer } from '../dist/server/studio-server.js';
import { STUDIO_KEY_COOKIE, createStudioSession } from '../dist/server/studio-session.js';
import { proposeLearning, loadLearnings } from "../dist/core/learnings.js";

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
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-bulk-api-'));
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

const BULK = '/api/pipeline/review/bulk';
console.log('studio bulk review routes');

await test('both are 403 without the key', async () => {
  await withStudio(async (studio) => {
    assert.equal((await request(studio.url, 'POST', BULK, { body: {} })).status, 403);
    assert.equal((await request(studio.url, 'POST', `${BULK}/undo`, { body: { batchId: 'rb-001' } })).status, 403);
  });
});

await test('GET is 405', async () => {
  await withStudio(async (studio) => {
    assert.equal((await request(studio.url, 'GET', BULK)).status, 405);
  });
});

await test('batch id round-trips and undo is keyed', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    proposeLearning(cwd, { insight: 'Use the helper' });
    const res = await request(studio.url, 'POST', BULK, { body: {}, cookie });
    assert.equal(res.status, 200);
    assert.match(res.body.batchId, /^rb-\d+$/);
    assert.equal(res.body.approved.length, 1);
    const undo = await request(studio.url, 'POST', `${BULK}/undo`, { body: { batchId: res.body.batchId }, cookie });
    assert.equal(undo.status, 200);
    assert.equal(undo.body.reverted.length, 1);
    const again = await request(studio.url, 'POST', `${BULK}/undo`, { body: { batchId: res.body.batchId }, cookie });
    assert.equal(again.status, 409);
  });
});

await test('unknown batch is 404', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const res = await request(studio.url, 'POST', `${BULK}/undo`, { body: { batchId: 'rb-999' }, cookie });
    assert.equal(res.status, 404);
    assert.equal(res.body.code, 'BATCH_NOT_FOUND');
  });
});

if (failures > 0) process.exit(1);
console.log('all passed');
