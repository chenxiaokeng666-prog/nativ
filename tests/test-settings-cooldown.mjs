import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { completeWithChain, providerCooldownRemaining } from '../dist/providers/index.js';
import { probeWaitMs, readCooldownMs, MAX_PROBE_WAIT_MS } from '../dist/runner/limit.js';
import { PauseBook } from '../dist/runner/pause-resume.js';
import { QueueRunner } from '../dist/runner/queue-runner.js';
import { defaultQueueDeps, loadQueueConfig } from '../dist/commands/queue.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';
import { handleQueueStart } from '../dist/server/routes/queue-routes.js';

console.log('--- Starting Settings Cooldown Tests ---');

const MIN = 60_000;
const NOW = 1_700_000_000_000;

function tempRoot(limits) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cooldown-'));
  if (limits !== undefined) {
    fs.mkdirSync(path.join(root, '.ai'));
    fs.mkdirSync(path.join(root, '.nativ'));
    fs.writeFileSync(path.join(root, '.nativ', 'config.json'), JSON.stringify({ limits }));
  }
  return root;
}

const limitJson = (result) => JSON.stringify({ type: 'result', is_error: true, result });
const fakeDeps = (result, env = {}) => ({
  hasBinary: () => true,
  env,
  now: () => NOW,
  spawn: async () => ({ code: 1, stdout: limitJson(result), stderr: '', timedOut: false }),
});

async function cooldownAfter(root, message) {
  await assert.rejects(completeWithChain('triage', root, { prompt: 'p' }, { deps: fakeDeps(message) }));
  return providerCooldownRemaining(root, 'claude-cli', NOW);
}

// A configured default and a provider override each change the wait without a reset time
{
  const noConfig = tempRoot();
  assert.equal(await cooldownAfter(noConfig, 'usage limit reached'), 20 * MIN, 'no config');
  const byDefault = tempRoot({ cooldownMinutes: { default: 30 } });
  assert.equal(await cooldownAfter(byDefault, 'usage limit reached'), 30 * MIN, 'default');
  const byProvider = tempRoot({ cooldownMinutes: { default: 30, 'claude-cli': 45 } });
  assert.equal(await cooldownAfter(byProvider, 'usage limit reached'), 45 * MIN, 'override');
  console.log('✔ default and override set the wait');

  // A reset time from the provider wins over both
  const epoch = Math.floor(NOW / 1000) + 3600;
  const reset = tempRoot({ cooldownMinutes: { default: 30, 'claude-cli': 45 } });
  assert.equal(await cooldownAfter(reset, `usage limit reached|${epoch}`), 3600_000);
  console.log('✔ a reset time still wins');
}

// With no config the probe wait is 20 minutes, doubling up to 4 hours
{
  const root = tempRoot();
  const start = readCooldownMs(root, 'claude-cli');
  assert.equal(start, 20 * MIN);
  const waits = [0, 1, 2, 3, 4, 9].map((n) => probeWaitMs(n, start));
  assert.deepEqual(waits, [20, 40, 80, 160, 240, 240].map((m) => m * MIN));
  assert.equal(MAX_PROBE_WAIT_MS, 240 * MIN);
  assert.equal(readCooldownMs(tempRoot({ cooldownMinutes: { 'codex-cli': 5 } }), 'codex-cli'), 5 * MIN);
  console.log('✔ the probe wait starts at 20 minutes and doubles to 4 hours');
}

// The supervisor's pause book starts from the stored start, doubling per failure
{
  const book = new PauseBook(tempRoot(), { now: () => NOW, setTimer: () => ({ clear() {} }), manual: true });
  const record = () => ({ taskId: 't1', status: 'running' });
  book.setProbeStart('t1', 7 * MIN);
  const limited = { limited: true, resumeAt: null };
  const first = record();
  book.pause(first, limited, () => {});
  assert.equal(first.resumeAt, NOW + 7 * MIN);
  const second = record();
  book.pause(second, limited, () => {});
  assert.equal(second.resumeAt, NOW + 14 * MIN);
  const reset = record();
  book.pause(reset, { limited: true, resumeAt: NOW + 5 * MIN }, () => {});
  assert.ok(reset.resumeAt >= NOW + 5 * MIN && reset.resumeAt < NOW + 7 * MIN, 'a reset time wins');
  console.log('✔ the supervisor pause starts from the setting');
}

// The queue's probe waits start from the setting and double
{
  let state = { v: 1, state: 'starting', host: 'cli', pid: 1, concurrency: 1, stopRequested: false };
  let clock = 0;
  const events = [];
  const deps = {
    supervisor: { getRun: () => null, listPaused: () => [] },
    milestone: () => null,
    store: { read: () => state, write: (p) => (state = { ...state, ...p }), release() {} },
    now: () => clock,
    reviews: { pending: () => true, run: async () => ({ limited: true, resumeAt: null }) },
    probe: async () => false,
    probeStartMs: 6 * MIN,
    notify() {},
    event: (e) => events.push(e),
  };
  const runner = new QueueRunner(deps);
  await runner.tick();
  assert.equal(state.state, 'paused_limit');
  assert.equal(state.probeWaitMs, 6 * MIN);
  assert.equal(Date.parse(state.resumeAt), 6 * MIN);
  clock = 6 * MIN;
  await runner.tick();
  assert.equal(state.probeWaitMs, 12 * MIN, 'a failed probe doubles the wait');
  console.log('✔ the queue probe starts from the setting');
}

// An invalid value fails naming the key, where the caller can handle it
{
  const root = tempRoot({ cooldownMinutes: { 'claude-cli': 0 } });
  const naming = /limits\.cooldownMinutes\.claude-cli/;
  assert.throws(() => readCooldownMs(root, 'claude-cli'), naming);
  await assert.rejects(
    completeWithChain('triage', root, { prompt: 'p' }, { deps: fakeDeps('usage limit reached') }),
    naming,
  );
  assert.equal(providerCooldownRemaining(root, 'claude-cli', NOW), 0, 'nothing was called or paused');
  assert.throws(() => defaultQueueDeps(root, {}, {}), naming, 'queue deps fail when built, before the loop');
  console.log('✔ an invalid value fails naming the key at the start');

  // The config load fails before any lock is taken, so Studio is not left "already running"
  assert.throws(() => loadQueueConfig(root), naming);
  assert.throws(
    () => handleQueueStart(root, {}, {}),
    (err) => err.status === 400 && naming.test(err.message),
  );
  assert.ok(!fs.existsSync(statePath(resolveState(root), 'queueLock')), 'no queue lock left behind');
  console.log('✔ a bad setting leaves no queue lock');
}

console.log('settings cooldown tests passed');
