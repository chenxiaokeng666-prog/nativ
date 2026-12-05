// Provider checks run side by side, one provider can be asked alone, and failures stay visible.
// Every check is injected: no real CLI, sign-in or network is used.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { listModels, listModelsSafe } from '../dist/providers/discovery.js';
import { PROVIDER_IDS } from '../dist/providers/types.js';
import {
  handleProviders, handleSettingsChecked, handleSettingsSave,
} from '../dist/server/routes/settings-routes.js';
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DELAY = 200;

function makeRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-speed-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  return dir;
}

function fakeList(id, state = 'connected') {
  const access = { id, state, via: 'subscription', expiresAt: null, checkedAt: new Date().toISOString() };
  const models = [{ id: `${id}-m`, label: `${id}-m`, efforts: null, tier: null }];
  return { models, source: 'prices', fetchedAt: access.checkedAt, access, locked: false };
}

// A check that waits, counts its calls and can be told to fail or hang.
function makeCheck(behaviour = {}) {
  const calls = [];
  const check = async (_root, id) => {
    calls.push(id);
    await sleep(behaviour[id]?.delay ?? DELAY);
    if (behaviour[id]?.throws) throw new Error('boom');
    if (behaviour[id]?.hang) await new Promise(() => {});
    return fakeList(id);
  };
  return { check, calls };
}

async function timed(fn) {
  const start = Date.now();
  const value = await fn();
  return { value, ms: Date.now() - start };
}

const noKeys = { keySource: () => null, env: {} };

await test('without the parameter the seven checks run side by side', async () => {
  const { check, calls } = makeCheck();
  const { value, ms } = await timed(() => handleProviders(makeRoot(), false, { ...noKeys, check }));
  assert.equal(value.providers.length, PROVIDER_IDS.length);
  assert.equal(calls.length, PROVIDER_IDS.length);
  assert.ok(ms < DELAY * 3, `took ${ms} ms, expected well under ${DELAY * PROVIDER_IDS.length}`);
});

await test('GET and PUT settings check side by side too', async () => {
  const get = await timed(() => handleSettingsChecked(makeRoot(), { ...noKeys, check: makeCheck().check }));
  assert.ok(get.ms < DELAY * 3, `GET took ${get.ms} ms`);
  const put = await timed(() =>
    handleSettingsSave(makeRoot(), { settings: {} }, { ...noKeys, check: makeCheck().check }));
  assert.ok(put.ms < DELAY * 3, `PUT took ${put.ms} ms`);
});

await test('asking for one provider checks and returns only that one', async () => {
  const { check, calls } = makeCheck();
  const reply = await handleProviders(makeRoot(), false, { ...noKeys, check }, { provider: 'codex-cli' }, true);
  assert.deepEqual(reply.providers.map((p) => p.id), ['codex-cli']);
  assert.deepEqual(calls, ['codex-cli']);
});

await test('an unknown provider id is 400 VALIDATION_ERROR', async () => {
  const { check, calls } = makeCheck();
  await assert.rejects(
    handleProviders(makeRoot(), false, { ...noKeys, check }, { provider: 'nope' }, true),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR',
  );
  assert.equal(calls.length, 0);
});

await test('the server refuses an unknown ?provider= with 400', async () => {
  const cwd = makeRoot();
  fs.writeFileSync(path.join(cwd, '.ai', 'master_plan.json'),
    JSON.stringify({ projectName: 'd', overallStatus: 'in_progress', activeMilestoneId: null, milestones: [] }));
  const studio = await startStudioServer({
    port: 0, cwd, connections: { dev: null, prod: null }, human: createStudioSession(),
  });
  try {
    const res = await new Promise((resolve, reject) => {
      http.get(new URL('/api/pipeline/providers?provider=nope', studio.url), (r) => {
        let text = '';
        r.on('data', (c) => (text += c));
        r.on('end', () => resolve({ status: r.statusCode, body: JSON.parse(text) }));
      }).on('error', reject);
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, 'VALIDATION_ERROR');
  } finally {
    await studio.close();
  }
});

await test('two requests for the same provider share one check', async () => {
  const { check, calls } = makeCheck();
  const root = makeRoot();
  const [a, b] = await Promise.all([
    listModelsSafe(root, 'codex-cli', { check }),
    listModelsSafe(root, 'codex-cli', { check }),
  ]);
  assert.equal(calls.length, 1);
  assert.equal(a.access.id, b.access.id);
});

await test('a provider that throws or hangs is unreachable and the others still answer', async () => {
  const { check } = makeCheck({
    'claude-cli': { throws: true }, 'codex-cli': { hang: true },
  });
  const { value, ms } = await timed(() =>
    handleProviders(makeRoot(), false, { ...noKeys, check, timeoutMs: 300 }));
  const byId = Object.fromEntries(value.providers.map((p) => [p.id, p]));
  assert.equal(byId['claude-cli'].state, 'unreachable');
  assert.match(byId['claude-cli'].error, /CHECK_FAILED/);
  assert.equal(byId['codex-cli'].state, 'unreachable');
  assert.match(byId['codex-cli'].error, /TIMEOUT/);
  assert.deepEqual(byId['codex-cli'].models, [], 'a failure is not shown as a list');
  assert.equal(byId['gemini-cli'].state, 'connected');
  assert.equal(byId['gemini-cli'].models.length, 1);
  assert.ok(ms < 1500, `took ${ms} ms`);
});

await test('two saves finishing at once keep both cache entries', async () => {
  const root = makeRoot();
  const env = { NATIV_GEMINI_API_KEY: 'fake-1', NATIV_OPENAI_API_KEY: 'fake-2' };
  const keySource = () => 'nativ environment variable';
  const fetch = async (url) => {
    await sleep(50);
    const body = String(url).includes('generativelanguage')
      ? { models: [{ name: 'models/g-one' }] }
      : { data: [{ id: 'gpt-one' }] };
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const deps = { env, keySource, fetch, refresh: true, fresh: true };
  const [g, o] = await Promise.all([
    listModels(root, 'gemini-api', deps),
    listModels(root, 'openai-api', deps),
  ]);
  assert.equal(g.source, 'api');
  assert.equal(o.source, 'api');
  const cache = JSON.parse(fs.readFileSync(path.join(root, '.nativ', 'models-cache.json'), 'utf-8'));
  assert.ok(cache['gemini-api'], 'gemini entry kept');
  assert.ok(cache['openai-api'], 'openai entry kept');
});

if (failures > 0) {
  console.error(`${failures} test(s) failed`);
  process.exit(1);
}
console.log('provider speed tests passed');
