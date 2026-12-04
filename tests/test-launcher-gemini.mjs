import assert from 'node:assert/strict';
import {
  GeminiAssembler,
  buildGeminiCommand,
  geminiCliLauncher,
  geminiOutcome,
  parseGeminiLine,
} from '../dist/runner/launchers/gemini-cli.js';
import { buildRunnerEnv } from '../dist/runner/cli-config.js';

console.log('--- Starting Gemini launcher tests ---');

const fixture = [
  '{"type":"init","session_id":"s1","model":"gemini-pro"}',
  '{"type":"message","role":"assistant","content":"Looking now"}',
  '{"type":"tool_use","tool_name":"run_shell_command","tool_id":"t1","parameters":{"command":"ls"}}',
  '{"type":"tool_result","tool_id":"t1","status":"success","output":"a.txt"}',
  '{"type":"tool_use","tool_name":"replace","tool_id":"t2","parameters":{"file_path":"a.txt"}}',
  '{"type":"result","status":"success","stats":{"input_tokens":5,"output_tokens":2}}',
];
const parsed = fixture.map(parseGeminiLine);
const types = parsed.flatMap((p) => p.parts.map(([type]) => type));
assert.deepEqual(types, ['session', 'assistant_text', 'tool_call', 'tool_result', 'edit']);
assert.equal(parsed[0].sessionId, 's1');
assert.equal(parsed[5].result.inputTokens, 5);
assert.equal(parsed[5].result.isError, false);

assert.equal(geminiOutcome(0, false, parsed[5].result, '', 's1').reason, 'done');
assert.equal(geminiOutcome(1, true, null, '', null).reason, 'stopped');
assert.equal(geminiOutcome(1, false, null, 'Please sign in to continue', null).reason, 'auth');
assert.equal(geminiOutcome(1, false, null, 'quota exceeded', null).reason, 'limit');
assert.equal(geminiOutcome(1, false, null, 'boom', null).reason, 'error');

// Warnings do not end the run; only severity error does.
const warn = parseGeminiLine('{"type":"error","severity":"warning","message":"slow"}');
assert.equal(warn.result, null);
assert.equal(warn.parts[0][0], 'note');
const fatal = parseGeminiLine('{"type":"error","severity":"error","message":"bad"}');
assert.equal(fatal.result.isError, true);

// A failed tool result without output falls back to error.message.
const failed = parseGeminiLine('{"type":"tool_result","tool_id":"t","status":"error","error":{"type":"x","message":"nope"}}');
assert.equal(failed.parts[0][1].output, 'nope');
assert.equal(failed.parts[0][1].isError, true);

// Cached tokens are not double counted.
const stats = '"stats":{"input_tokens":100,"cached":60,"output_tokens":3,"tool_calls":4}';
const usage = parseGeminiLine(`{"type":"result","status":"success",${stats}}`).result;
assert.equal(usage.inputTokens, 40);
assert.equal(usage.cacheReadTokens, 60);
assert.equal(usage.turns, 0);

// Delta chunks join into one assistant_text part.
const asm = new GeminiAssembler();
const chunk = (t) => asm.push(parseGeminiLine(`{"type":"message","role":"assistant","content":"${t}","delta":true}`));
assert.deepEqual([chunk('Hel'), chunk('lo')], [[], []]);
const joined = asm.push(parseGeminiLine('{"type":"tool_use","tool_name":"x","tool_id":"1"}'));
assert.deepEqual(joined.map(([t]) => t), ['assistant_text', 'tool_call']);
assert.equal(joined[0][1].text, 'Hello');

// Exit 41 is auth; 53 is an error.
assert.equal(geminiOutcome(41, false, null, '', null).reason, 'auth');
assert.equal(geminiOutcome(53, false, null, '', null).reason, 'error');

assert.ok(!buildGeminiCommand(null).includes(' -m '));
assert.ok(buildGeminiCommand('flash').includes('-m flash'));
assert.throws(() => buildGeminiCommand('x; rm'));
assert.equal(geminiCliLauncher.id, 'gemini-cli');

// Provider keys never reach the child env.
const secretName = (vendor) => [vendor, 'API', 'KEY'].join('_');
const env = buildRunnerEnv({ PATH: 'p', [secretName('GEMINI')]: 'a' }, { [secretName('GOOGLE')]: 'c' });
assert.deepEqual(Object.keys(env), ['PATH']);

console.log('Gemini launcher tests passed');
