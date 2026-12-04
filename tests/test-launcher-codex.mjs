import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import {
  CODEX_UNTRUSTED_MESSAGE,
  codexArgs,
  codexLineEvent,
  createCodexLauncher,
} from '../dist/runner/launchers/codex-cli.js';

console.log('--- Starting Codex launcher tests ---');

const fixture = [
  '{"type":"thread.started","thread_id":"t1"}',
  '{"type":"item.completed","item":{"id":"1","type":"agent_message","text":"hi"}}',
  '{"type":"item.completed","item":{"id":"2","type":"command_execution","command":"ls","aggregated_output":"a","exit_code":0}}',
  '{"type":"item.completed","item":{"id":"3","type":"file_change","changes":[{"path":"a.ts","kind":"update"}]}}',
  '{"type":"turn.completed","usage":{"input_tokens":3,"output_tokens":4}}',
];
const kinds = fixture.flatMap((l) => codexLineEvent(l).parts.map(([t]) => t));
assert.deepEqual(kinds, ['session', 'assistant_text', 'tool_call', 'tool_result', 'edit', 'usage']);

function fakeSpawn(calls, lines, code) {
  return (command, args) => {
    calls.push([command, args]);
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    setImmediate(() => {
      child.stdout.write(lines.map((l) => `${l}\n`).join(''));
      setImmediate(() => child.emit('close', code));
    });
    return child;
  };
}
const request = (parts = []) => ({
  cwd: '.', prompt: 'p', model: 'm', effort: 'high',
  onPart: (p) => parts.push(...p), onUsage: () => {}, onStep: () => {},
});

// Untrusted: nothing is spawned and the run pauses like a sign-in.
const calls = [];
const untrusted = createCodexLauncher({ isTrusted: () => false, spawn: fakeSpawn(calls, [], 0) });
const refusal = await untrusted.start(request()).wait();
assert.equal(refusal.reason, 'auth');
assert.equal(refusal.message, CODEX_UNTRUSTED_MESSAGE);
assert.equal(calls.length, 0);

// Trusted: starts and maps the stream.
const parts = [];
const trusted = createCodexLauncher({ isTrusted: () => true, spawn: fakeSpawn(calls, fixture, 0) });
const done = await trusted.start(request(parts)).wait();
assert.equal(calls.length, 1);
assert.equal(done.reason, 'done');
assert.equal(done.sessionId, 't1');
assert.ok(parts.some(([t]) => t === 'edit'));

// Auth text resolves auth; a limit text resolves limit.
const authLines = ['{"type":"error","message":"Not logged in: run codex login"}'];
const auth = createCodexLauncher({ isTrusted: () => true, spawn: fakeSpawn([], authLines, 1) });
assert.equal((await auth.start(request()).wait()).reason, 'auth');
const limitLines = ['{"type":"turn.failed","error":{"message":"usage limit reached"}}'];
const limited = createCodexLauncher({ isTrusted: () => true, spawn: fakeSpawn([], limitLines, 1) });
assert.equal((await limited.start(request()).wait()).reason, 'limit');

assert.ok(calls.every(([, args]) => !args.includes('--dangerously-bypass-hook-trust')));
const bare = codexArgs({ model: null, effort: null });
assert.ok(!bare.some((a) => a.includes('bypass')));
assert.ok(!bare.includes('-m'));

console.log('Codex launcher tests passed');
