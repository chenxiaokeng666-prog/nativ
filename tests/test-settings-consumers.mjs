import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadQueueConfig } from '../dist/commands/queue.js';
import { foldScorecard, DEFAULT_THRESHOLDS } from '../dist/core/scorecard/fold.js';
import { loadSettings } from '../dist/core/settings/load.js';
import { appendEvent, pruneEvents, eventsDir, readEvents } from '../dist/core/activity/event-log.js';

console.log('--- Settings consumers ---');

function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-consumers-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  if (config) {
    fs.mkdirSync(path.join(dir, '.nativ'));
    fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config));
  }
  return dir;
}

const event = (at) => ({ v: 1, at, kind: 'tool', src: 'hook', lane: { id: 'main' }, data: { name: 'Edit', ok: true } });
const segs = (root) => (fs.existsSync(eventsDir(root)) ? fs.readdirSync(eventsDir(root)).sort() : []);
const old = (root, days) => {
  const day = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  fs.mkdirSync(eventsDir(root), { recursive: true });
  fs.writeFileSync(path.join(eventsDir(root), `events-${day}-00.jsonl`), JSON.stringify(event(`${day}T00:00:00.000Z`)) + '\n');
};

// Concurrency: default, setting up to 8, flag wins, limits
assert.equal(loadQueueConfig(project()).concurrency, 2);
assert.equal(loadQueueConfig(project({ queue: { concurrency: 8 } })).concurrency, 8);
assert.equal(loadQueueConfig(project({ queue: { concurrency: 8 } }), { concurrency: 3 }).concurrency, 3);
assert.equal(loadQueueConfig(project(), { concurrency: 7 }).concurrency, 7);
assert.throws(() => loadQueueConfig(project({ queue: { concurrency: 9 } })), /queue\.concurrency/);
assert.throws(() => loadQueueConfig(project(), { concurrency: 9 }), /--concurrency/);

// Scorecard thresholds
assert.deepEqual(DEFAULT_THRESHOLDS, { minRate: 5, fewTasks: 10 });
const task = { id: 't1', milestoneId: 'm1', targetFiles: [], completed: true };
const groupWith = (t) => foldScorecard([], [task], 'role', undefined, t).scorecard.groups[0];
if (groupWith(DEFAULT_THRESHOLDS)) assert.equal(groupWith(DEFAULT_THRESHOLDS).fewTasks, true);
const bench = loadSettings(project({ benchmarks: { minRate: 2, fewTasks: 3 } })).benchmarks;
assert.equal(bench.minRate, 2);
assert.equal(bench.fewTasks, 3);
assert.throws(() => loadSettings(project({ benchmarks: { minRate: 0 } })), /benchmarks\.minRate/);

// Retention: days setting changes what is pruned
const keep = project({ activity: { retainDays: 30 } });
old(keep, 20);
assert.deepEqual(pruneEvents(keep), []);
const drop = project({ activity: { retainDays: 5 } });
old(drop, 20);
assert.equal(pruneEvents(drop).length, 1);
const dflt = project();
old(dflt, 20);
assert.equal(pruneEvents(dflt).length, 1);
const recent = project();
old(recent, 3);
assert.deepEqual(pruneEvents(recent), []);

// Invalid setting: prune throws naming the key; appending still works
const bad = project({ activity: { retainDays: 'x' } });
assert.throws(() => pruneEvents(bad), /activity\.retainDays/);
assert.equal(appendEvent(bad, event(new Date().toISOString())), true);
assert.equal(readEvents(bad).events.length, 1);
assert.equal(segs(bad).length, 1);

// Hook path: the daily prune error is swallowed after the event is written
const { runHookEvent } = await import('../dist/commands/hook-event.js');
const stdin = (await import('node:stream')).Readable.from([Buffer.from(JSON.stringify({
  hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: 'a.ts' },
  tool_response: {}, cwd: bad, session_id: 's1',
}))]);
const realStdin = Object.getOwnPropertyDescriptor(process, 'stdin');
Object.defineProperty(process, 'stdin', { value: Object.assign(stdin, { destroy() {} }), configurable: true });
const before = readEvents(bad).events.length;
await runHookEvent(bad);
Object.defineProperty(process, 'stdin', realStdin);
assert.equal(readEvents(bad).events.length, before + 1);
assert.ok(fs.existsSync(path.join(bad, ".nativ", "events-prune.stamp")));

console.log('PASS');
