import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ensureProjectId, readProjectId, slugFromFolder, replaceProjectId, checkProject,
  registerProject, readRegistry, registryPath, unregisterProject, readRootCommit,
} from '../src/modules/state/index.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-pid-'));
const home = path.join(tmp, 'home');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' });

function makeRepo(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q');
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
  return dir;
}

try {
  assert.equal(slugFromFolder('My Cool_Project!!'), 'my-cool-project');
  assert.equal(slugFromFolder('x'.repeat(40)).length, 24);
  assert.equal(slugFromFolder('###'), 'project');

  const a = makeRepo('proj-a');
  assert.equal(readProjectId(a), null);
  const id = ensureProjectId(a);
  assert.match(id, /^proj-a-[0-9a-f]{8}$/);
  assert.equal(ensureProjectId(a), id);
  assert.equal(readProjectId(a), id);
  assert.ok(readRootCommit(a));
  assert.ok(!fs.existsSync(path.join(a, 'nativ.json')));

  assert.equal(checkProject(home, id, a).status, 'new');
  registerProject(home, id, a);
  assert.equal(checkProject(home, id, a).status, 'same');
  assert.equal(readRegistry(home)[id].root, path.resolve(a));
  assert.ok(fs.existsSync(registryPath(home)));

  // Copy: same config, old folder still there.
  const b = path.join(tmp, 'proj-b');
  fs.cpSync(a, b, { recursive: true });
  const copy = checkProject(home, id, b);
  assert.equal(copy.status, 'copy');
  assert.throws(() => registerProject(home, id, b), /copy of .*nativ init --new-id/);
  const fresh = replaceProjectId(b);
  assert.notEqual(fresh, id);
  assert.equal(checkProject(home, fresh, b).status, 'new');

  // Move: old folder gone.
  const c = path.join(tmp, 'proj-c');
  fs.renameSync(a, c);
  assert.equal(checkProject(home, id, c).status, 'moved');
  registerProject(home, id, c);
  assert.equal(readRegistry(home)[id].root, path.resolve(c));
  assert.equal(checkProject(home, id, c).status, 'same');

  unregisterProject(home, id);
  assert.equal(readRegistry(home)[id], undefined);
  console.log('project id and registry: ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
