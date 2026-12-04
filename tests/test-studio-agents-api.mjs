// Studio agents route: idle role cards, no unstarted tasks, notRecorded is a count.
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
console.log('studio agents route');

await test('GET /agents lists one idle card per role and a numeric notRecorded', async () => {
  await withStudio(async (studio) => {
    const r = await get(studio.url, '/api/pipeline/agents');
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(typeof r.body.notRecorded, 'number');
    assert.ok(r.body.agents.length > 0);
    for (const a of r.body.agents) {
      assert.equal(a.state, 'idle');
      assert.equal(a.taskId, null);
      assert.equal(a.stats.tasks, 0);
    }
    assert.ok(!r.body.agents.some((a) => a.taskId === 'task-1'));
  });
});

if (failures > 0) process.exit(1);
