// Propose, list and refusal wording points agents at nativ review, never at approve.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runLearnPropose, runLearnList, runLearnDecide } from '../dist/commands/learn.js';
import { outcomeLine } from '../dist/commands/review.js';
import { refuseHeadless, REVIEW_HINT, PROPOSE_NOTE } from '../dist/core/human-gate.js';

function captureLines(fn) {
  const lines = [];
  const log = console.log;
  const err = console.error;
  console.log = (...a) => lines.push(a.join(' '));
  console.error = (...a) => lines.push(a.join(' '));
  try { fn(); } finally { console.log = log; console.error = err; }
  return lines.join('\n');
}

async function withoutTerminal(fn) {
  const stdin = process.stdin.isTTY;
  const stdout = process.stdout.isTTY;
  process.stdin.isTTY = undefined;
  process.stdout.isTTY = undefined;
  try { return await fn(); } finally {
    process.stdin.isTTY = stdin;
    process.stdout.isTTY = stdout;
  }
}

async function run(root) {
  assert.match(PROPOSE_NOTE, /Another agent reviews it: nativ review\./);
  assert.match(PROPOSE_NOTE, /The owner sees the result in the Studio and can undo it\./);

  const proposed = captureLines(() => runLearnPropose('Use short names', root, { role: 'backend' }));
  assert.ok(proposed.includes(PROPOSE_NOTE), 'propose ends with the review sentences');
  assert.doesNotMatch(proposed, /approve/);

  const listed = captureLines(() => runLearnList(root));
  assert.match(listed, /1 waiting for review: nativ review/);
  assert.doesNotMatch(listed, /approve/);

  const exitBefore = process.exitCode;
  const refused = await withoutTerminal(() => captureLines(() => {
    refuseHeadless('nativ learn approve', REVIEW_HINT);
  }));
  assert.match(refused, /Agents ask for a review instead: nativ review/);
  process.exitCode = exitBefore;

  const decided = await withoutTerminal(() => captureLines(() => {
    runLearnDecide('pc-00', 'approved', root);
  }));
  assert.match(decided, /Agents ask for a review instead: nativ review/);
  process.exitCode = exitBefore;

  const skip = outcomeLine({ kind: 'plan_change', ref: 'pc-01', result: 'skipped', reason: 'H1' });
  assert.match(skip, /already reviewed/);
  assert.doesNotMatch(skip, /H1/);

  console.log('✔ Test 1: propose, list and refused decide point at nativ review');
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-wording-'));
fs.mkdirSync(path.join(root, '.ai'));
try {
  await run(root);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
