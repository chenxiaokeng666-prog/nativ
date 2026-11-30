import assert from 'node:assert/strict';
import { agentEnv } from '../dist/runner/agent-env.js';
import { buildRunnerEnv } from '../dist/runner/cli-config.js';

const keys = ['NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY',
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'CODEX_API_KEY'];
const base = { PATH: '/bin' };
for (const k of keys) base[k] = 'x';
const out = agentEnv(base, { ANTHROPIC_API_KEY: 'y', KEEP: '1' });
for (const k of keys) assert.equal(out[k], undefined, k);
assert.equal(out.PATH, '/bin');
assert.equal(out.KEEP, '1');

const runner = buildRunnerEnv({ ...base, NATIV_RUNNER_PASS_ENV: keys.join(',') }, { OPENAI_API_KEY: 'z' });
for (const k of keys) assert.equal(runner[k], undefined, k);
console.log('agent-env ok');
