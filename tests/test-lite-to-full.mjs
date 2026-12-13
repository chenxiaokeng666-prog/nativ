import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/tools/init.ts';
import { runParts } from '../src/commands/parts.ts';
import { loadSettings } from '../src/core/settings/load.ts';
import { planStore } from '../src/modules/plan/index.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-l2f-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.NATIV_HEADLESS = '1';
const log = console.log;
console.log = () => {};

function lite() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-l2f-'));
  initProject(dir, { detectBinary: () => false, lite: true, legacyState: true });
  return dir;
}

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  });
}

const templates = {
  contracts: ['.ai/api_contracts.json', '.ai/db_schema.json'],
  roles: [
    '.ai/subagents/architect.md', '.ai/subagents/documenter.md', '.ai/subagents/database.md',
    '.ai/subagents/backend.md', '.ai/subagents/frontend.md', '.ai/subagents/qa-tester.md',
  ],
  design: ['.ai/ui_specs.md'],
};

try {
  for (const [part, files] of Object.entries(templates)) {
    const dir = lite();
    const planPath = planStore.planStorePath(dir);
    const planBefore = fs.readFileSync(planPath);
    for (const f of files) assert.equal(fs.existsSync(path.join(dir, f)), false, `${part}: ${f} absent`);

    runParts('on', part, dir);
    for (const f of files) assert.ok(fs.existsSync(path.join(dir, f)), `${part}: ${f} added`);
    assert.ok(loadSettings(dir).parts.includes(part), `${part} is on`);
    assert.ok(planBefore.equals(fs.readFileSync(planPath)), `${part}: plan bytes unchanged`);

    // Twice is a no-op.
    const snapshot = Object.fromEntries(listFiles(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
    runParts('on', part, dir);
    const after = Object.fromEntries(listFiles(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
    assert.deepEqual(after, snapshot, `${part}: second run changes nothing`);

    // A user-edited file is never overwritten.
    const mine = path.join(dir, files[0]);
    fs.writeFileSync(mine, 'user edit');
    runParts('off', part, dir);
    runParts('on', part, dir);
    assert.equal(fs.readFileSync(mine, 'utf8'), 'user edit', `${part}: user edit kept`);
    assert.ok(planBefore.equals(fs.readFileSync(planPath)), `${part}: plan still unchanged`);
  }

  // Parts without templates change settings only.
  const dir = lite();
  const before = listFiles(dir).filter((f) => !f.startsWith('.nativ/'));
  runParts('on', 'style', dir);
  assert.deepEqual(listFiles(dir).filter((f) => !f.startsWith('.nativ/')), before);
  assert.ok(loadSettings(dir).parts.includes('style'));
} finally {
  console.log = log;
}
console.log('test-lite-to-full: ok');
