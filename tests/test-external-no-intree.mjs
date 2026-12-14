import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
const { resolveState } = await import('../src/modules/state/index.ts');
const { runValidate } = await import('../src/commands/validate.ts');
const { runStatus } = await import('../src/commands/status.ts');
const { runUpdate } = await import('../src/commands/update.ts');
const { runTaskList } = await import('../src/commands/task.ts');
const { runWhere } = await import('../src/commands/state.ts');

// Runs fn, returning everything it printed.
async function capture(fn) {
  const out = [];
  const saved = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...a) => out.push(a.join(' '));
  try {
    await fn();
  } catch (err) {
    out.push(String(err && err.message));
  } finally {
    Object.assign(console, saved);
    process.exitCode = 0;
  }
  return out.join('\n');
}

const stateDir = resolveState(p.repo).stateDir;
const noInTree = (label) => {
  assert.ok(!fs.existsSync(path.join(p.repo, '.ai')), `${label} created .ai/`);
  assert.ok(!fs.existsSync(path.join(p.repo, '.nativ')), `${label} created .nativ/`);
};
const noLegacyHint = (label, text) => {
  assert.ok(!/No \.ai\/ directory found/.test(text), `${label} names .ai/ directory`);
  assert.ok(!/in \.nativ\/config\.json/.test(text), `${label} names .nativ/config.json`);
};

const runs = {
  validate: () => runValidate(p.repo),
  status: () => runStatus(p.repo),
  update: () => runUpdate(p.repo),
  'task list': () => runTaskList(p.repo, {}),
  where: () => runWhere(p.repo, {}),
};
const texts = {};
for (const [label, fn] of Object.entries(runs)) {
  texts[label] = await capture(fn);
  noInTree(label);
  noLegacyHint(label, texts[label]);
}

// update with no state names the resolved folder, not .ai/.
assert.ok(texts.update.includes(stateDir), `update message should name ${stateDir}`);

p.cleanup();
console.log('external no in-tree ok');
