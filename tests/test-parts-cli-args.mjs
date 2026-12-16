import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Command } from 'commander';
import { buildCli } from '../src/commands/registry/build-cli.ts';
import { ALL_GROUPS, ALL_RECORDS } from '../src/commands/registry/index.ts';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-args-'));
const realCwd = process.cwd();
process.chdir(root);

async function run(...args) {
  const program = new Command();
  program.exitOverride();
  buildCli(program, ALL_RECORDS, ALL_GROUPS);
  const realLog = console.log;
  let out = '';
  console.log = (text = '') => { out += `${text}\n`; };
  try {
    await program.parseAsync(['node', 'nativ', ...args]);
  } finally {
    console.log = realLog;
  }
  return out;
}

try {
  assert.ok((await run('parts')).length > 0, 'parts lists');
  const json = await run('parts', '--json');
  assert.doesNotThrow(() => JSON.parse(json), 'parts --json prints JSON');
  const listed = async () => JSON.parse(await run('parts', '--json'));
  await run('parts', 'off', 'evals');
  assert.ok((await listed()).off.includes('evals'), 'evals is off after parts off');
  assert.ok(!(await listed()).on.includes('evals'), 'evals not listed on');
  await run('parts', 'on', 'evals');
  assert.ok((await listed()).on.includes('evals'), 'evals is on after parts on');
} finally {
  process.chdir(realCwd);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
console.log('parts cli args ok');
