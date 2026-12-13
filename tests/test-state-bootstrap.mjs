// Bootstrap: new, same, moved, copy statuses plus the --new-id and --adopt options.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';
import { bootstrapState } from '../src/modules/state/bootstrap.ts';
import { readProjectId, readRegistry } from '../src/modules/state/index.ts';

// Backstop: a call that ignores its explicit home still lands in a temp folder.
process.env.NATIV_HOME = makeExternalProject({ register: false }).home;

function cloneOf(p, name) {
  const dest = path.join(p.tmp, name);
  git(p.tmp, 'clone', '-q', p.repo, dest);
  return dest;
}

function freshRepo(name) {
  const p = makeExternalProject({ register: false });
  return { ...p, name };
}

// new: no id, no registry entry yet
const a = freshRepo('new');
git(a.repo, 'config', '--local', '--unset', 'nativ.projectId');
const created = bootstrapState({ root: a.repo, home: a.home });
assert.equal(created.status, 'new');
assert.ok(readProjectId(a.repo));
assert.ok(fs.existsSync(path.join(a.home, 'projects', created.id, 'local')));
assert.equal(readRegistry(a.home)[created.id].root, a.repo);

// same: running again changes nothing
const again = bootstrapState({ root: a.repo, home: a.home });
assert.equal(again.status, 'same');
assert.equal(again.id, created.id);

// moved: the old folder is gone, the id and state folder stay
const moved = path.join(a.tmp, 'moved');
fs.renameSync(a.repo, moved);
const afterMove = bootstrapState({ root: moved, home: a.home });
assert.equal(afterMove.status, 'moved');
assert.equal(afterMove.id, created.id);
assert.equal(readRegistry(a.home)[created.id].root, moved);

// copy: the old folder still exists, so bootstrap refuses and names the flags
const b = freshRepo('copy');
const first = bootstrapState({ root: b.repo, home: b.home });
const copy = cloneOf(b, 'copy-of');
git(copy, 'config', '--local', 'nativ.projectId', first.id);
assert.throws(() => bootstrapState({ root: copy, home: b.home }), /--new-id.*--adopt/s);
assert.equal(readRegistry(b.home)[first.id].root, b.repo);

// --new-id: a fresh id and empty state, the original is untouched
const fresh = bootstrapState({ root: copy, home: b.home, newId: true });
assert.notEqual(fresh.id, first.id);
assert.equal(readProjectId(copy), fresh.id);
assert.deepEqual(fs.readdirSync(path.join(b.home, 'projects', fresh.id)), ['local']);
assert.equal(readRegistry(b.home)[first.id].root, b.repo);

// --adopt: refused while the old folder exists
const c = freshRepo('adopt');
const orig = bootstrapState({ root: c.repo, home: c.home });
const clone2 = cloneOf(c, 'adopt-clone');
git(clone2, 'config', '--local', 'nativ.projectId', orig.id);
assert.throws(() => bootstrapState({ root: clone2, home: c.home, adopt: true, confirm: orig.id }));

// --adopt: needs the typed id, then takes over once the old folder is gone
fs.rmSync(c.repo, { recursive: true, force: true });
assert.throws(() => bootstrapState({ root: clone2, home: c.home, adopt: true }), /confirm/i);
assert.throws(() => bootstrapState({ root: clone2, home: c.home, adopt: true, confirm: 'nope' }));
const adopted = bootstrapState({ root: clone2, home: c.home, adopt: true, confirm: orig.id });
assert.equal(adopted.id, orig.id);
assert.equal(readRegistry(c.home)[orig.id].root, clone2);

for (const p of [a, b, c]) p.cleanup();
console.log('test-state-bootstrap: ok');

