import assert from 'node:assert/strict';
import { agentEnv, withoutNativKeys } from '../dist/runner/agent-env.js';
import { executeVerification } from '../dist/core/verifier/executor.js';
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

// The helper drops only nativ's own keys, in any letter case.
const mixed = withoutNativKeys({ Nativ_Openai_Api_Key: 'x', nativ_gemini_api_key: 'x', OPENAI_API_KEY: 'x', KEEP: '1' });
assert.deepEqual(Object.keys(mixed).sort(), ['KEEP', 'OPENAI_API_KEY']);

// A check command sees none of nativ's keys, with or without a passed env.
const show = 'console.log(Object.keys(process.env).filter((k) => /^(nativ_.*_key|openai_api_key|keep)$/i.test(k)).map((k) => k.toUpperCase()).sort().join())';
const cmd = `"${process.execPath}" -e "${show}"`;
const fake = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, Nativ_Anthropic_Api_Key: 'f', NATIV_OPENAI_API_KEY: 'f',
  nativ_gemini_api_key: 'f', OPENAI_API_KEY: 'f', KEEP: '1' };
const passed = await executeVerification(cmd, process.cwd(), 30000, { env: fake });
assert.equal(passed.stdout.trim(), 'KEEP,OPENAI_API_KEY');
Object.assign(process.env, { Nativ_Anthropic_Api_Key: 'f', NATIV_OPENAI_API_KEY: 'f', NATIV_GEMINI_API_KEY: 'f', KEEP: '1' });
const implicit = await executeVerification(cmd, process.cwd(), 30000);
assert.equal(implicit.stdout.trim().replace(/,?OPENAI_API_KEY/, ''), 'KEEP');
console.log('agent-env ok');
