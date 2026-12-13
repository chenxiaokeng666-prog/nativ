import assert from 'node:assert/strict';
import { toV2 } from '../dist/runner/transcript.js';
import {
  antigravityCliLauncher,
  antigravityModel,
  buildAntigravityArgs,
  finishTurn,
  outcome,
  parseAntigravityLine,
} from '../dist/runner/launchers/antigravity-cli.js';

console.log('--- Starting Antigravity launcher tests ---');

assert.equal(antigravityCliLauncher.id, 'antigravity-cli');

const fixture = [
  '{"event":"init","model":"m-1","cwd":"/x"}',
  '{"event":"step_update","conversation_id":"c1","step_index":1,"text_delta":"hello"}',
  '{"event":"step_update","conversation_id":"c1","step_index":2,"tool_name":"run_command","state":"RUNNING"}',
  '{"event":"step_update","conversation_id":"c1","step_index":2,"tool_name":"run_command","state":"DONE"}',
  'not json',
  '{"event":"result","status":"SUCCESS","num_turns":1,"usage":{"input_tokens":5}}',
];
const seen = new Set();
const kinds = [];
let conversation = null;
for (const raw of fixture) {
  const line = parseAntigravityLine(raw, seen);
  if (line.conversationId) conversation = line.conversationId;
  for (const [type, f] of line.parts) kinds.push(toV2(type, f)[0]);
}
assert.equal(conversation, 'c1');
for (const kind of ['say', 'tool', 'status']) assert.ok(kinds.includes(kind), kind);
assert.equal(kinds.filter((k) => k === 'tool').length, 2, 'one call, one result');
assert.equal(parseAntigravityLine(fixture[5]).result.inputTokens, 5);

const base = { cwd: '.', prompt: 'p', model: null, effort: null };
const bare = buildAntigravityArgs(base);
assert.ok(!bare.includes('--model') && !bare.includes('--conversation'));
const resume = buildAntigravityArgs({ ...base, model: 'm', effort: 'high', conversationId: 'c9' });
assert.deepEqual(resume.slice(-4), ['--model', 'm-high', '--conversation', 'c9']);
assert.equal(antigravityModel('m-high', 'high'), 'm-high');

assert.equal(outcome(1, false, null, 'Error: authentication required', null).reason, 'auth');
assert.equal(outcome(0, false, null, '', 'c1').reason, 'done');
assert.equal(outcome(0, true, null, '', null).reason, 'stopped');

// A queued owner message is one user line after the turn; none closes stdin.
const writes = [];
let ended = false;
const sink = { write: (t) => writes.push(t), end: () => { ended = true; } };
finishTurn(sink, 'more please');
assert.equal(writes.length, 1);
assert.deepEqual(JSON.parse(writes[0]), { event: 'user', message: { content: 'more please' } });
assert.ok(writes[0].endsWith('\n') && !ended);
finishTurn(sink, null);
assert.ok(ended);

console.log('Antigravity launcher tests passed');
