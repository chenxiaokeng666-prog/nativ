import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

console.log('--- Starting /nativ:init command and nativ_init mode checks ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(repoRoot, rel)).href);
const { createMcpServer } = await load('dist/mcp/server.js');
const { resolveState } = await load('dist/modules/state/state-paths.js');
// External state needs a git folder and a nativ home that is not the real one
process.env.NATIV_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-init-state-'));
const { renderInitCommand } = await load('scripts/sync-plugin.mjs');

// Test 1: the committed command is the generated text and asks one question, then calls the tool
{
  const committed = fs.readFileSync(path.join(repoRoot, 'plugin', 'commands', 'init.md'), 'utf8');
  assert.equal(committed.replace(/\r\n/g, '\n'), renderInitCommand(), 'the file matches its generator');
  const tool = 'mcp__plugin_nativ_nativ__nativ_init';
  assert.match(committed, new RegExp(`allowed-tools: ${tool}`));
  assert.match(committed, /lite or full\?/);
  assert.match(committed, /`mode` set to `"lite"` or `"full"`/);
  assert.ok(!/\bbash\b/i.test(committed.split('---')[1]), 'no shell tool is allowed');
  console.log('✔ Test 1: command text asks lite or full and calls nativ_init with mode');
}

async function callInit(args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-init-cmd-'));
  spawnSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"fixture"}');
  const server = createMcpServer(dir);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-init-home-'));
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  try {
    const result = await client.callTool({ name: 'nativ_init', arguments: args });
    return { dir, home, result };
  } finally {
    process.env.HOME = saved.HOME ?? '';
    process.env.USERPROFILE = saved.USERPROFILE ?? '';
    await client.close();
  }
}

const stateOf = (dir) => resolveState(dir).stateDir;
const planOf = (dir) => path.join(stateOf(dir), 'master_plan.json');

// Test 2: the schema offers the mode
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-init-schema-'));
  const server = createMcpServer(dir);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const { tools } = await client.listTools();
  const init = tools.find((t) => t.name === 'nativ_init');
  assert.deepEqual(init.inputSchema.properties.mode.enum, ['lite', 'full']);
  assert.ok(!(init.inputSchema.required ?? []).includes('mode'), 'mode is optional');
  await client.close();
  console.log('✔ Test 2: nativ_init takes an optional mode of lite or full');
}

// Test 3: lite writes state only; no contracts, empty plan; no user-level file written
{
  const { dir, home, result } = await callInit({ mode: 'lite' });
  assert.ok(!result.isError, result.content[0].text);
  const plan = JSON.parse(fs.readFileSync(planOf(dir), 'utf8'));
  assert.deepEqual(plan.milestones, [], 'the plan is empty');
  assert.ok(!fs.existsSync(path.join(stateOf(dir), 'db_schema.json')), 'no contract files');
  assert.deepEqual(fs.readdirSync(home), [], 'nothing written to the user home, so no prompt or mirror');
  console.log('✔ Test 3: mode lite gives an empty plan and no contracts');
}

// Test 4: full and the default both write the contracts
for (const args of [{ mode: 'full' }, {}]) {
  const { dir, home, result } = await callInit(args);
  assert.ok(!result.isError, result.content[0].text);
  assert.ok(fs.existsSync(path.join(stateOf(dir), 'db_schema.json')), `contracts written for ${JSON.stringify(args)}`);
  assert.deepEqual(fs.readdirSync(home), [], 'the deny-mirror offer stays out of MCP init');
}
console.log('✔ Test 4: full and no mode write contracts and never touch the user home');

console.log('All /nativ:init command checks passed.');
