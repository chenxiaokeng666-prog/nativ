// Studio home layout and benchmarks summary routes.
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


function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-home-api-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'now', status: 'in_progress', tasks: [] }] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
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

const HOME = '/api/pipeline/studio/home';
console.log('studio home routes');

await test('GET home answers default tiles and density', async () => {
  await withStudio(async (studio) => {
    const r = await request(studio.url, 'GET', HOME);
    assert.equal(r.status, 200);
    assert.equal(r.body.density, 'comfortable');
    assert.ok(r.body.tiles.includes('agents'));
    assert.ok(!r.body.tiles.includes('worktrees'));
  });
});

await test('PUT without the key is 403', async () => {
  await withStudio(async (studio) => {
    const r = await request(studio.url, 'PUT', HOME, { body: { tiles: ['agents'], density: 'compact' } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'HUMAN_KEY_REQUIRED');
  });
});

await test('PUT refuses unknown tile ids and bad density', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const bad = await request(studio.url, 'PUT', HOME, { cookie, body: { tiles: ['nope'], density: 'compact' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.code, 'VALIDATION_ERROR');
    const dense = await request(studio.url, 'PUT', HOME, { cookie, body: { tiles: ['feed'], density: 'tiny' } });
    assert.equal(dense.status, 400);
  });
});

await test('PUT saves and GET returns the saved layout', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const put = await request(studio.url, 'PUT', HOME, { cookie, body: { tiles: ['feed', 'agents'], density: 'compact' } });
    assert.equal(put.status, 200);
    const r = await request(studio.url, 'GET', HOME);
    assert.deepEqual(r.body.tiles, ['feed', 'agents']);
    assert.equal(r.body.density, 'compact');
  });
});

await test('GET benchmarks summary has the contract shape and validates by', async () => {
  await withStudio(async (studio) => {
    const r = await request(studio.url, 'GET', '/api/pipeline/benchmarks/summary');
    assert.equal(r.status, 200);
    assert.equal(r.body.measures.length, 4);
    assert.ok(Array.isArray(r.body.rows) && Array.isArray(r.body.trend));
    assert.equal(r.body.notRecorded, 0);
    assert.equal(r.body.suggestion, null);
    const bad = await request(studio.url, 'GET', '/api/pipeline/benchmarks/summary?by=x');
    assert.equal(bad.status, 400);
  });
});

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('all passed');
