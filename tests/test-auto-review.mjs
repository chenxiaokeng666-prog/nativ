import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isProposalEvent, startAutoReview } from '../dist/commands/hook-event.js';
import {
  AUTO_REVIEW_DELAY_MS, autoReviewEnabled, reviewLocked, runAutoReview,
} from '../dist/core/review/review-run.js';

const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const tool = (data) => ({ v: 1, at: '', src: 'hook', lane: { id: 's:x' }, kind: 'tool', data: { ok: true, ...data } });
const dirs = [];
const project = (config) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-auto-review-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.nativ'));
  fs.mkdirSync(path.join(dir, '.ai'));
  if (config) fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config));
  return dir;
};

try {
  // The proposals another agent reviews, by shell command or MCP tool; a failed one starts nothing.
  assert.equal(isProposalEvent(tool({ name: 'Bash', nativ: 'learn propose' })), true);
  assert.equal(isProposalEvent(tool({ name: 'Bash', nativ: 'plan propose' })), true);
  assert.equal(isProposalEvent(tool({ name: 'Bash', nativ: 'task escalate' })), true);
  assert.equal(isProposalEvent(tool({ name: 'mcp__plugin_nativ_nativ__nativ_learn_propose' })), true);
  assert.equal(isProposalEvent(tool({ name: 'Bash', nativ: 'learn propose', ok: false })), false);
  assert.equal(isProposalEvent(tool({ name: 'Bash', nativ: 'task start' })), false);
  // A proposal filed second in a chained shell line still counts.
  const chained = tool({ name: 'Bash', nativ: 'task block' });
  const first = 'nativ task block task-1 --reason x';
  assert.equal(isProposalEvent(chained, `${first}; nativ plan propose task-1 --note y`), true);
  assert.equal(isProposalEvent(chained, 'cd x && nativ task escalate task-1 --type schema_flaw'), true);
  assert.equal(isProposalEvent(chained, `${first} && nativ status`), false);
  assert.equal(isProposalEvent(chained, 'echo "nativ plan propose"'), false);
  assert.equal(isProposalEvent({ ...tool({ name: 'Bash' }), kind: 'agent', data: { phase: 'stop' } }), false);

  // The hook starts the run detached and never waits for it; a spawn failure is swallowed.
  const calls = [];
  const fake = (cmd, args, opts) => (calls.push({ cmd, args, opts }), { on() {}, unref() {} });
  assert.equal(startAutoReview('/proj', fake), true);
  assert.equal(calls[0].cmd, process.execPath);
  assert.deepEqual(calls[0].args.slice(1), ['review', '--auto', '--dir', '/proj']);
  assert.equal(calls[0].opts.detached, true);
  assert.equal(calls[0].opts.stdio, 'ignore');
  assert.equal(startAutoReview('/proj', () => { throw new Error('no spawn'); }), false);

  // review.auto is on unless it is false.
  assert.equal(autoReviewEnabled(project()), true);
  assert.equal(autoReviewEnabled(project({ review: { auto: false } })), false);

  // A burst waits first; a running review is waited out rather than skipped, so its late proposals are seen.
  const dir = project();
  const lock = path.join(dir, '.nativ', 'review.lock');
  fs.mkdirSync(lock);
  assert.equal(reviewLocked(dir), true);
  let clock = Date.now();
  const slept = [];
  let ran = 0;
  await runAutoReview(dir, {
    now: () => clock,
    sleep: async (ms) => {
      slept.push(ms);
      clock += ms;
      if (slept.length === 3) fs.rmSync(lock, { recursive: true, force: true });
    },
    run: async () => { ran += 1; },
  });
  assert.equal(slept[0], AUTO_REVIEW_DELAY_MS);
  assert.equal(slept.length, 3, 'polled until the lock was gone');
  assert.equal(ran, 1);

  // A lock left by a crash is stale and does not block the run.
  fs.mkdirSync(lock);
  const old = new Date(Date.now() - 11 * 60 * 1000);
  fs.utimesSync(lock, old, old);
  assert.equal(reviewLocked(dir), false);

  // The command: --auto with review.auto false returns at once, prints nothing and calls no model.
  const off = project({ review: { auto: false } });
  fs.writeFileSync(path.join(off, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [] }));
  const started = Date.now();
  const r = spawnSync(process.execPath, [cli, 'review', '--auto', '--dir', off], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.ok(Date.now() - started < AUTO_REVIEW_DELAY_MS, 'it did not wait for a review it will not run');
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}

console.log('auto review: ok');
