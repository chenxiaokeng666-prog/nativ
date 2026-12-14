// migrate --remove-old: preflight, rollback, resume and lock text. Written first; fails until the fix lands.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';

process.env.NATIV_PROVIDER_CHILD = '1';

const project = makeExternalProject({ register: false });
const { repo, home } = project;
process.env.NATIV_HOME = home;
const { LEGACY_DIRS, STATE_NAMES, clearProjectId } = await import('../src/modules/state/index.ts');
const app = await import('../src/app/index.ts');
const { migrateCopy, planRemoveOld, applyRemoveOld, makeTrash } = app;

clearProjectId(repo);
const ai = path.join(repo, LEGACY_DIRS.state);
const nativ = path.join(repo, LEGACY_DIRS.settings);
fs.mkdirSync(ai, { recursive: true });
fs.mkdirSync(nativ, { recursive: true });
fs.writeFileSync(path.join(ai, STATE_NAMES.plan.rel), JSON.stringify({ milestones: [] }));
fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":1}');
migrateCopy(repo, home);

const unchanged = () => assert.ok(fs.existsSync(ai) && fs.existsSync(nativ));
const lockError = (code) => Object.assign(new Error(`${code}: locked`), { code });
// Real renames, except the ones that match `locked`, which throw the given code.
const opsLocking = (locked, code = 'EPERM') => ({
  rename: (from, to) => {
    if (locked(from)) throw lockError(code);
    fs.renameSync(from, to);
  },
  copy: () => assert.fail('copy must not run'),
});
const plan = () => {
  const p = planRemoveOld(repo, home);
  assert.equal(p.ok, true, p.reason);
  return p;
};
const journalFile = (p) => path.join(home, 'projects', p.projectId, 'remove-old.journal.json');
const readJournal = (p) => JSON.parse(fs.readFileSync(journalFile(p), 'utf8'));

// Preflight: a folder that cannot be renamed stops everything before any move.
for (const folder of [ai, nativ]) {
  const p = plan();
  const ops = opsLocking((from) => from.startsWith(folder));
  assert.throws(
    () => applyRemoveOld(p, home, makeTrash(() => false, ops), ops),
    new RegExp(path.basename(folder).replace('.', '\\.')),
  );
  unchanged();
  assert.equal(fs.existsSync(journalFile(p)), false, 'no journal before preflight passes');
}

// EPERM on the second move: the first is rolled back and the project is as it began.
{
  const p = plan();
  let moves = 0;
  const ops = {
    rename: (from, to) => {
      // Preflight probes rename to a sibling; only real moves into trash count.
      if (to.includes(`${path.sep}trash${path.sep}`)) moves += 1;
      if (moves === 2) throw lockError('EPERM');
      fs.renameSync(from, to);
    },
    copy: () => assert.fail('copy must not run'),
  };
  assert.throws(() => applyRemoveOld(p, home, makeTrash(() => false, ops), ops), /Close Claude Code/);
  unchanged();
  assert.equal(fs.readFileSync(path.join(nativ, 'config.json'), 'utf8'), '{"x":1}');
  assert.equal(readJournal(p).status, 'rolled-back');
}

// Resume: a journal with one done move and one pending finishes without re-verifying.
{
  const p = plan();
  const [first, second] = p.paths;
  const dest = path.join(home, 'trash', p.projectId, 'resume');
  fs.mkdirSync(dest, { recursive: true });
  const toFirst = path.join(dest, path.basename(first));
  const toSecond = path.join(dest, path.basename(second));
  fs.renameSync(first, toFirst);
  fs.writeFileSync(journalFile(p), JSON.stringify({
    status: 'moving',
    entries: [
      { from: first, to: toFirst, status: 'done' },
      { from: second, to: toSecond, status: 'pending' },
    ],
  }));
  // The project now lacks a folder, so a fresh verify would fail; resume must not run it.
  const resumed = planRemoveOld(repo, home);
  applyRemoveOld(resumed, home, makeTrash(() => false));
  assert.ok(fs.existsSync(toFirst) && fs.existsSync(toSecond));
  assert.equal(fs.existsSync(first) || fs.existsSync(second), false);
}

// Lock codes give the plain text telling the user what to close.
for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
  fs.mkdirSync(ai, { recursive: true });
  fs.mkdirSync(nativ, { recursive: true });
  const ops = opsLocking(() => true, code);
  const p = { ok: true, projectRoot: repo, projectId: 'x', paths: [ai, nativ], checked: 0 };
  assert.throws(
    () => applyRemoveOld(p, home, makeTrash(() => false, ops), ops),
    /Close Claude Code sessions and Studio.*Nothing was changed/s,
  );
}

console.log('migrate remove-old atomic tests passed');
