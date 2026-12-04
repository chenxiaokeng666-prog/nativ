import assert from 'node:assert/strict';
import { buildDefaultClaudeCommand } from '../dist/runner/cli-config.js';
import { ClaudeStreamReader, claudeCliLauncher } from '../dist/runner/launchers/claude-cli.js';

console.log('--- Starting Claude launcher tests ---');

const bare = buildDefaultClaudeCommand(null, null, undefined, null);
assert.ok(!bare.includes('--model'), 'no model flag without a model');
assert.ok(!bare.includes('--effort'), 'no effort flag without an effort');
const full = buildDefaultClaudeCommand(null, 'm-1', undefined, 'high');
assert.ok(full.includes('--model m-1') && full.includes('--effort high'));

const seen = [];
const reader = new ClaudeStreamReader((e) => seen.push(e));
reader.push('{"type":"system","subtype":"init","model":"m","session_id":"s1"}\n{"type":"res');
assert.equal(seen.length, 1);
assert.equal(seen[0].line.sessionId, 's1');
reader.push('ult","is_error":false,"num_turns":1}');
reader.flush();
assert.equal(seen.length, 2);
assert.equal(seen[1].line.result.turns, 1);
assert.equal(new ClaudeStreamReader(() => {}).push('x'.repeat(20), 10), 'x'.repeat(20));

assert.equal(claudeCliLauncher.id, 'claude-cli');
assert.equal(typeof claudeCliLauncher.start, 'function');

// The child environment carries no provider key (stub launch: no real claude is spawned).
const { buildRunnerEnv } = await import('../dist/runner/cli-config.js');
const env = buildRunnerEnv(
  { PATH: 'p', NATIV_ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'b', ANTHROPIC_API_KEY: 'c' },
  { GEMINI_API_KEY: 'd' },
);
assert.deepEqual(Object.keys(env), ['PATH']);

console.log('Claude launcher tests passed');
