import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALL_RECORDS } from '../src/commands/registry/index.ts';
import { COMMAND_PARTS, TOOL_PARTS, partOffMessage } from '../src/modules/settings/parts.ts';
import { projectConfigPath } from '../src/modules/settings/settings-write.ts';

const byPart = (map) => {
  const out = {};
  for (const [name, part] of Object.entries(map)) (out[part] ??= []).push(name);
  return out;
};

assert.deepEqual(byPart(COMMAND_PARTS), {
  db: ['db.status', 'db.inspect', 'db.diff', 'db.sync', 'db.ui'],
  studio: ['studio'],
  queue: ['queue.start', 'queue.stop', 'queue.pause', 'queue.status', 'runs.list', 'runs.show', 'stop'],
  contracts: ['triage', 'test.gen', 'contract.diff'],
  review: ['review', 'digest.list', 'digest.seen'],
  design: ['design.check'],
  style: ['style.scan', 'style.show'],
});
assert.deepEqual(byPart(TOOL_PARTS), {
  db: ['db_status', 'db_inspect', 'db_diff'],
  queue: ['queue_stop', 'queue_status'],
  review: ['review', 'digest'],
  contracts: ['triage', 'test_gen', 'contract_diff'],
});

// Every gated command exists, and its MCP tool (if any) is gated to the same part.
for (const [id, part] of Object.entries(COMMAND_PARTS)) {
  const rec = ALL_RECORDS.find((r) => r.id === id);
  assert.ok(rec, `no record for ${id}`);
  if (rec.mcpTool) assert.equal(TOOL_PARTS[rec.mcpTool], part, `${id} tool part`);
}
// Core approvals and undo are never gated.
for (const id of ['digest.undo', 'style.decide', 'task.start', 'status']) assert.equal(COMMAND_PARTS[id], undefined);

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'part-gate-all-'));
const file = projectConfigPath(root);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify({ parts: [] }));
const cwd = process.cwd();
process.chdir(root);

// One command per gated part, with the arguments the CLI would pass.
const CASES = [
  ['db.status', [root]], ['studio', [root]], ['queue.status', [root]], ['stop', [root]],
  ['triage', [undefined, root, {}]], ['review', [[], { dir: root }]], ['design.check', [[], {}]],
  ['style.scan', [root, {}]],
];
const realExit = process.exit;
const realError = console.error;
for (const [id, args] of CASES) {
  let exitCode;
  let printed = '';
  process.exit = (code) => { exitCode = code; throw new Error('exit'); };
  console.error = (text) => { printed += text; };
  try {
    const handler = await ALL_RECORDS.find((r) => r.id === id).load();
    await handler(...args);
  } catch {
    // process.exit is stubbed to throw
  } finally {
    process.exit = realExit;
    console.error = realError;
  }
  assert.equal(exitCode, 1, id);
  assert.equal(printed, partOffMessage(COMMAND_PARTS[id]), id);
}
process.chdir(cwd);
fs.rmSync(root, { recursive: true, force: true });
console.log('part gate all ok');
