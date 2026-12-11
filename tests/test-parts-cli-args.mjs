import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Command } from 'commander';
import { buildCli } from '../src/commands/registry/build-cli.ts';
import { ALL_GROUPS, ALL_RECORDS } from '../src/commands/registry/index.ts';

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
  await run('parts', 'off', 'evals');
  await run('parts', 'on', 'evals');
} finally {
  process.chdir(realCwd);
}
console.log('parts cli args ok');
