import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { postMessage } from '../dist/core/inbox.js';
import { runInboxKey, takeRunMessages } from '../dist/runner/inbox-bridge.js';
import { parseGeminiLine } from '../dist/runner/launchers/gemini-cli.js';
import { codexLineEvent } from '../dist/runner/launchers/codex-cli.js';
import { TranscriptWriter } from '../dist/runner/transcript.js';
import { readTranscript, formatTranscript } from '../dist/runner/transcript-view.js';

console.log('--- Starting transcript writer tests ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-transcript-writers-'));
const writer = new TranscriptWriter(path.join(root, 't.jsonl'));

postMessage(root, runInboxKey('r1'), 'use the small fix');
takeRunMessages(root, 'r1', 7, writer);

const gemini = '{"type":"tool_use","tool_name":"replace","tool_id":"t2","parameters":'
  + '{"file_path":"a.txt","old_string":"one\\ntwo","new_string":"three"}}';
writer.writeParts(parseGeminiLine(gemini).parts);

const codex = '{"type":"item.completed","item":{"id":"3","type":"file_change","changes":'
  + '[{"path":"a.ts","kind":"update"},{"path":"b.ts","kind":"add"}]}}';
writer.writeParts(codexLineEvent(codex).parts);

const { events } = readTranscript(writer.file);
const owner = events.find((e) => e.kind === 'owner');
assert.equal(owner.deliveredStep, 7);

const edits = events.filter((e) => e.kind === 'edit');
assert.equal(edits.length, 3);
assert.deepEqual(
  edits.map((e) => e.path),
  ['a.txt', 'a.ts', 'b.ts'],
);
assert.equal(edits[0].added, 1);
assert.equal(edits[0].removed, 2);
assert.equal(edits[0].diff, '-one\n-two\n+three');
assert.equal(edits[1].added, 0);
assert.equal(edits[1].diff, '');

const view = formatTranscript(events);
assert.match(view, /owner message \(step 7\)/);
assert.match(view, /edit a\.txt \(\+1 -2\)/);
assert.match(view, /edit b\.ts \(\+0 -0\)/);

fs.rmSync(root, { recursive: true, force: true });
console.log('Transcript writer tests passed.');
