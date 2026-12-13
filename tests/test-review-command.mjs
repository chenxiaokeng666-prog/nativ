// Review and digest commands: output, filters, deny rules and the read-only MCP surface.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runDigestList, runDigestSeen, runReview } from '../dist/commands/review.js';
import { appendDigest } from '../dist/core/review-digest.js';
import { buildDesiredConfig } from '../dist/core/setup/config-merger.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-revcmd-'));
fs.mkdirSync(path.join(root, '.ai'));
const person = { kind: 'person', name: 'Ann', via: 'cli' };
appendDigest(root, { kind: 'lesson', ref: 'l1', summary: 'one', decision: 'approved', decider: person, undo: {} });
appendDigest(root, { kind: 'style', ref: 's1', summary: 'two', decision: 'rejected', decider: person, undo: {} });

function capture(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  try { fn(); } finally { console.log = orig; }
  return lines.join('\n');
}

try {
  const all = JSON.parse(capture(() => runDigestList(root, { json: true })));
  assert.equal(all.entries.length, 2);
  const lessons = JSON.parse(capture(() => runDigestList(root, { json: true, kind: 'lesson' })));
  assert.equal(lessons.entries.length, 1);

  const bad = capture(() => runDigestList(root, { kind: 'nope' }));
  assert.equal(bad, '');
  assert.equal(process.exitCode, 1);
  process.exitCode = undefined;

  const dry = [];
  const origLog = console.log;
  console.log = (...a) => dry.push(a.join(' '));
  try { await runReview([], root, { dryRun: true, json: true }); } finally { console.log = origLog; }
  assert.ok(Array.isArray(JSON.parse(dry.join('\n'))));

  const deny = buildDesiredConfig({ command: 'nativ', prefixArgs: [] }).deny;
  assert.ok(deny.includes('Bash(nativ digest undo *)'));
  assert.ok(deny.includes('Bash(nativ digest seen *)'));
  assert.equal(typeof runDigestSeen, 'function');
  console.log('review command tests passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
