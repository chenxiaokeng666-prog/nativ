// init and init --lite on a fresh git repo create external state and no in-tree files.
// Run with: node --import tsx tests/test-init-external.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { initProject } from '../src/tools/init.js';
import { resolveState } from '../src/modules/state/state-paths.js';
import { readProjectId } from '../src/modules/state/project-id.js';
import { checkProject } from '../src/modules/state/project-registry.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-init-ext-'));
const home = path.join(tmp, 'home');
process.env.NATIV_HOME = home;

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

function freshRepo(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 't@example.com');
  git(dir, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

function checkExternal(name, options) {
  const dir = freshRepo(name);
  const run = initProject(dir, options);
  assert.equal(run.failed, false, `${name}: init failed: ${run.errors.join('\n')}`);
  assert.equal(git(dir, 'status', '--porcelain').trim(), '', `${name}: git status not empty`);
  for (const inTree of ['.ai', '.nativ', '.gitignore']) {
    assert.equal(fs.existsSync(path.join(dir, inTree)), false, `${name}: ${inTree} in tree`);
  }
  const loc = resolveState(dir, { home });
  assert.equal(loc.mode, 'external', `${name}: state is not external`);
  const id = readProjectId(dir);
  assert.ok(id, `${name}: no project id`);
  assert.equal(checkProject(home, id, dir).status, 'same', `${name}: not registered`);
  assert.ok(loc.stateDir.startsWith(home), `${name}: state outside the temp home`);
  assert.ok(fs.existsSync(loc.stateDir), `${name}: state dir missing`);
}

try {
  checkExternal('full', {});
  checkExternal('lite', { lite: true });
  const plain = path.join(tmp, 'plain');
  fs.mkdirSync(plain);
  const refused = initProject(plain, {});
  assert.equal(refused.failed, true, 'non-git folder must be refused');
  const text = refused.errors.join('\n');
  assert.ok(text.includes('git init') && text.includes('--legacy-state'), text);
  console.log('init external state: ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
