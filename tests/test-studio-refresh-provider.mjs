// The providers refresh route reads its body: bad provider values are refused before any discovery runs.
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

function post(baseUrl, pathname, body, cookie) {
  const url = new URL(pathname, baseUrl);
  const headers = { 'Content-Type': 'application/json', Cookie: cookie };
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: 'POST', headers }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-refresh-provider-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: null, milestones: [] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  return dir;
}

async function withStudio(fn) {
  const cwd = makeProject();
  const human = createStudioSession();
  const studio = await startStudioServer({ port: 0, cwd, connections: { dev: null, prod: null }, human });
  const key = new URL(human.launchUrl('http://127.0.0.1:1/')).searchParams.get('key');
  try {
    await fn(studio, `${STUDIO_KEY_COOKIE}=${key}`);
  } finally {
    await studio.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

console.log('studio providers refresh body');

await test('an unknown provider is a 400 VALIDATION_ERROR', async () => {
  await withStudio(async (studio, cookie) => {
    const r = await post(studio.url, '/api/pipeline/providers/refresh', { provider: 'nope' }, cookie);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'VALIDATION_ERROR');
  });
});

await test('a non-string provider is a 400 VALIDATION_ERROR', async () => {
  await withStudio(async (studio, cookie) => {
    const r = await post(studio.url, '/api/pipeline/providers/refresh', { provider: 42 }, cookie);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'VALIDATION_ERROR');
  });
});

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
console.log('all passed');
