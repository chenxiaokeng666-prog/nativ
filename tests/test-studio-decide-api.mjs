// Studio owner decisions: keyed lessons, style and release routes, and the keyed triage config.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { startStudioServer } from '../dist/server/studio-server.js';
import { STUDIO_KEY_COOKIE, createStudioSession } from '../dist/server/studio-session.js';
import { proposeLearning } from '../dist/core/learnings.js';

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

const task = (id, status) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles: [],
  status, verificationCommand: 'true',
});

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-decide-api-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  const plan = {
    projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'now', status: 'in_progress', tasks: [task('t1', 'blocked')] }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan, null, 2));
  const style = {
    version: 1, project: {}, folders: {}, patterns: [],
    decisions: [{ rule: 'raw-sql', status: 'pending', evidence: { files: [] } }],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'code_style.json'), JSON.stringify(style));
  const ledger = { t1: { consecutiveFailures: 0, lastFailureTime: '', patchCount: 0, verifyFailures: 3 } };
  fs.writeFileSync(path.join(dir, '.ai', '.governor_ledger.json'), JSON.stringify(ledger));
  proposeLearning(dir, { insight: 'Use the helper', role: 'backend' });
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

console.log('studio decide routes');

await test('every decision route refuses a request without the key', async () => {
  await withStudio(async (studio) => {
    const posts = ['/learnings/decide', '/style/decide', '/tasks/release', '/triage/config'];
    for (const p of posts) {
      const r = await request(studio.url, 'POST', `/api/pipeline${p}`, { body: {} });
      assert.equal(r.status, 403, p);
      assert.equal(r.body.error?.code ?? r.body.code, 'HUMAN_KEY_REQUIRED', p);
    }
  });
});

await test('a keyed lesson decision records a studio person', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const list = await request(studio.url, 'GET', '/api/pipeline/learnings');
    const [l] = list.body.learnings;
    const r = await request(studio.url, 'POST', '/api/pipeline/learnings/decide', {
      cookie, body: { id: l.id, decision: 'approve', seen: l.seen },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.learning.status, 'approved');
    assert.equal(r.body.learning.decidedVia, 'studio');
    assert.equal(r.body.learning.decider.kind, 'person');
  });
});

await test('a stale lesson stamp is refused', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const list = await request(studio.url, 'GET', '/api/pipeline/learnings');
    const r = await request(studio.url, 'POST', '/api/pipeline/learnings/decide', {
      cookie, body: { id: list.body.learnings[0].id, decision: 'approve', seen: 'old' },
    });
    assert.equal(r.status, 400);
  });
});

await test('a keyed style decision is stored as a studio person', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const r = await request(studio.url, 'POST', '/api/pipeline/style/decide', {
      cookie, body: { rule: 'raw-sql', follow: 'nativ' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.decisions[0].status, 'nativ');
    assert.equal(r.body.decisions[0].decidedVia, 'studio');
    const bad = await request(studio.url, 'POST', '/api/pipeline/style/decide', {
      cookie, body: { rule: 'raw-sql', follow: 'maybe' },
    });
    assert.equal(bad.status, 400);
  });
});

await test('releasing a gate-blocked task resets its attempts', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const r = await request(studio.url, 'POST', '/api/pipeline/tasks/release', {
      cookie, body: { taskId: 't1' },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.change.decidedVia, 'studio');
    const plan = JSON.parse(fs.readFileSync(path.join(cwd, '.ai', 'master_plan.json'), 'utf8'));
    assert.equal(plan.milestones[0].tasks[0].status, 'pending');
    const ledger = JSON.parse(fs.readFileSync(path.join(cwd, '.ai', '.governor_ledger.json'), 'utf8'));
    assert.equal(ledger.t1.verifyFailures, 0);
  });
});

await test('a keyed triage config is accepted', async () => {
  await withStudio(async (studio, cwd, cookie) => {
    const r = await request(studio.url, 'POST', '/api/pipeline/triage/config', {
      cookie, body: { autoTriageEnabled: false },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });
});

if (failures) {
  console.error(`${failures} test(s) failed`);
  process.exit(1);
}
console.log('all passed');
