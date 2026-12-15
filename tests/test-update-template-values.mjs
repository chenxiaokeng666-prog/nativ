// update backfills its JSON contracts with escaped values: quotes, backslashes and $& stay exact.
// Run with: npm run build && node tests/test-update-template-values.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initProject } from '../dist/tools/init.js';
import { runUpdate } from '../dist/commands/update.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-update-values-'));
const home = path.join(tmp, 'home');
process.env.NATIV_HOME = home;

const NAME = 'demo "quoted" \\back\\slash $& $\' $$';
const CONTRACTS = ['dbSchema', 'apiContracts'];

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function freshRepo() {
  const dir = path.join(tmp, 'project');
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: NAME }, null, 2) + '\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

try {
  const dir = freshRepo();
  const run = initProject(dir, { detectBinary: () => false });
  assert.equal(run.failed, false, `init failed: ${run.errors.join('\n')}`);
  const loc = resolveState(dir, { home });
  for (const name of CONTRACTS) fs.rmSync(statePath(loc, name));

  await runUpdate(dir, { detectBinary: () => false });
  for (const name of CONTRACTS) {
    const file = statePath(loc, name);
    assert.ok(fs.existsSync(file), `${name}: update did not backfill it`);
    const contract = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(contract.projectName, NAME, `${name}: project name changed`);
  }
  assert.notEqual(process.exitCode, 1, 'update: validation of the project failed');
  console.log('update template values: ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
