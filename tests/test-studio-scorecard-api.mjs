// Studio scorecard routes: validation, empty scorecard, unknown milestone and task.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startStudioServer } from '../dist/server/studio-server.js';
import { createStudioSession } from '../dist/server/studio-session.js';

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

function get(baseUrl, pathname) {
  return new Promise((resolve, reject) => {
    http.get(new URL(pathname, baseUrl), (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
    }).on('error', reject);
  });
}

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-scorecard-api-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  const plan = { projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'now', status: 'in_progress',
      tasks: [{ id: 'task-1', title: 't', status: 'pending', targetFiles: ['a.ts'] }] }] };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan));
  return dir;
}

async function withStudio(fn) {
  const cwd = makeProject();
  const human = createStudioSession();
  const studio = await startStudioServer({ port: 0, cwd, connections: { dev: null, prod: null }, human });
  try {
    await fn(studio);
  } finally {
    await studio.close();
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

const P = '/api/pipeline/scorecard';
console.log('studio scorecard routes');

await test('GET /scorecard answers a scorecard and validates its query', async () => {
  await withStudio(async (studio) => {
    const r = await get(studio.url, P);
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.scorecard.by, 'both');
    const role = await get(studio.url, `${P}?by=role&milestone=m1&since=2026-01-01`);
    assert.equal(role.body.scorecard.by, 'role');
    assert.equal((await get(studio.url, `${P}?by=x`)).body.code, 'VALIDATION_ERROR');
    assert.equal((await get(studio.url, `${P}?since=yesterday`)).status, 400);
    const ms = await get(studio.url, `${P}?milestone=m9`);
    assert.equal(ms.status, 400);
    assert.equal(ms.body.code, 'MILESTONE_NOT_FOUND');
  });
});

await test('GET /scorecard/task needs an id and a scored task', async () => {
  await withStudio(async (studio) => {
    assert.equal((await get(studio.url, `${P}/task`)).body.code, 'VALIDATION_ERROR');
    const r = await get(studio.url, `${P}/task?id=task-9`);
    assert.equal(r.status, 400);
    assert.equal(r.body.code, 'TASK_NOT_FOUND');
  });
});

if (failures) process.exit(1);
