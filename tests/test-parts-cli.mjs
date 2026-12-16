import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALL_RECORDS } from '../src/commands/registry/index.ts';
import { runStudio } from '../src/commands/registry.ts';
import { partOffMessage } from '../src/modules/settings/index.ts';
import { projectConfigPath } from '../src/modules/settings/settings-write.ts';

const parts = ALL_RECORDS.find((r) => r.id === 'parts');
assert.ok(parts, 'parts command is registered');
assert.equal(parts.cli.usage, 'parts [action] [part] [targetDir]');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-cli-'));
const file = projectConfigPath(root);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify({ parts: ['db'] }));

const realExit = process.exit;
const realError = console.error;
let exitCode;
let printed = '';
process.exit = (code) => { exitCode = code; throw new Error('exit'); };
console.error = (text) => { printed += text; };
try {
  await runStudio(root);
} catch {
  // process.exit is stubbed to throw
} finally {
  process.exit = realExit;
  console.error = realError;
}
assert.equal(exitCode, 1);
assert.equal(printed, partOffMessage('studio'));
fs.rmSync(root, { recursive: true, force: true });
console.log('parts cli ok');
