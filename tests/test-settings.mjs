import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadSettings, writeSettings } from '../dist/core/settings/load.js';
import { parseSettings } from '../dist/core/settings/schema.js';

const d = parseSettings({});
assert.equal(d.limits.cooldownMinutes.default, 20);
assert.equal(d.queue.concurrency, 2);
assert.equal(d.checks.timeoutSeconds, 120);
assert.equal(d.checks.fullSuiteGateSeconds, 900);
assert.equal(d.checks.archiveSuiteMinutes, 30);
assert.equal(d.review.timeoutSeconds, 120);
assert.equal(d.benchmarks.minRate, 5);
assert.equal(d.benchmarks.fewTasks, 10);
assert.equal(d.benchmarks.targets.firstTryRate, 0.8);
assert.equal(d.activity.retainDays, 14);
assert.equal(d.activity.retainMegabytes, 100);
assert.equal(d.roles.worker.provider, 'claude-cli');
assert.equal(d.roles.worker.model, null);

assert.throws(
  () => parseSettings({ checks: { timeoutSeconds: 5 } }),
  /checks\.timeoutSeconds must be a whole number from 10 to 3600/,
);
assert.throws(() => parseSettings({ roles: { pm: { effort: 'x' } } }), /roles\.pm\.effort/);

const legacy = parseSettings({ providers: { worker: 'codex-cli' }, models: { 'codex-cli': 'm1' } });
assert.equal(legacy.roles.worker.provider, 'codex-cli');
assert.equal(legacy.roles.worker.model, 'm1');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const file = path.join(root, '.nativ', 'config.json');
fs.writeFileSync(file, JSON.stringify({ enforcement: 'x', custom: 1 }));
assert.equal(loadSettings(root).queue.concurrency, 2);
writeSettings(root, { queue: { concurrency: 4 } });
assert.equal(loadSettings(root).queue.concurrency, 4);
const onDisk = JSON.parse(fs.readFileSync(file, 'utf-8'));
assert.equal(onDisk.custom, 1);
assert.equal(onDisk.enforcement, 'x');
fs.rmSync(root, { recursive: true, force: true });
console.log('settings tests passed');
