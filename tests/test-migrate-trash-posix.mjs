// migrate --remove-old with an OS trash that moves the folder away. Written first; fails until the fix.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';

process.env.NATIV_PROVIDER_CHILD = '1';

const first = makeExternalProject({ register: false });
process.env.NATIV_HOME = first.home;
const state = await import('../src/modules/state/index.ts');
const app = await import('../src/app/index.ts');
const { LEGACY_DIRS, STATE_NAMES, APPEND_ONLY, clearProjectId } = state;
const { migrateCopy, planRemoveOld, applyRemoveOld, makeTrash } = app;

const logRel = STATE_NAMES[APPEND_ONLY[0]].rel;

// A fresh project with a copied state folder and one log already in the copy.
function setup(project) {
  const { repo, home } = project;
  clearProjectId(repo);
  const ai = path.join(repo, LEGACY_DIRS.state);
  const nativ = path.join(repo, LEGACY_DIRS.settings);
  fs.mkdirSync(path.join(ai, path.dirname(logRel)), { recursive: true });
  fs.mkdirSync(nativ, { recursive: true });
  fs.writeFileSync(path.join(ai, STATE_NAMES.plan.rel), JSON.stringify({ milestones: [] }));
  fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":1}');
  fs.writeFileSync(path.join(ai, logRel), 'one\n');
  migrateCopy(repo, home);
  const p = planRemoveOld(repo, home);
  assert.equal(p.ok, true, p.reason);
  const copy = path.join(home, 'projects', p.projectId, logRel);
  return { repo, home, ai, nativ, p, copy };
}

// An OS trash that moves the folder out of the nativ trash, as gio or Finder would.
function osTrash(home, seen = []) {
  const bin = path.join(home, 'os-trash');
  fs.mkdirSync(bin, { recursive: true });
  return (file) => {
    seen.push(file);
    fs.renameSync(file, path.join(bin, `${seen.length}-${path.basename(file)}`));
    return true;
  };
}

// Log bytes written after the verify still reach the copy.
{
  const s = setup(first);
  fs.appendFileSync(path.join(s.ai, logRel), 'two\n');
  applyRemoveOld(s.p, s.home, makeTrash(osTrash(s.home)));
  assert.equal(fs.readFileSync(s.copy, 'utf8'), 'one\ntwo\n');
}

// A log that exists only in the trashed folder is copied whole.
{
  const s = setup(makeExternalProject({ register: false }));
  const extra = path.join(path.dirname(logRel), 'late-only.jsonl');
  fs.writeFileSync(path.join(s.ai, extra), 'late\n');
  applyRemoveOld(s.p, s.home, makeTrash(osTrash(s.home)));
  const copied = path.join(s.home, 'projects', s.p.projectId, extra);
  assert.equal(fs.readFileSync(copied, 'utf8'), 'late\n');
}

// A failing second forward move into nativ's trash restores the first folder.
{
  const s = setup(makeExternalProject({ register: false }));
  const trashDir = path.join(s.home, 'trash') + path.sep;
  let moves = 0;
  const ops = {
    rename: (from, to) => {
      if (to.startsWith(trashDir)) {
        moves += 1;
        if (moves === 2) throw new Error('EPERM: locked');
      }
      fs.renameSync(from, to);
    },
    copy: (from, to) => fs.cpSync(from, to, { recursive: true }),
  };
  const noOsTrash = () => false;
  assert.throws(() => applyRemoveOld(s.p, s.home, makeTrash(noOsTrash, ops), ops));
  assert.equal(moves, 2, 'the second move was attempted');
  assert.ok(fs.existsSync(s.ai) && fs.existsSync(s.nativ), 'both folders restored');
}

// The OS hand-off comes after the tail sync and its failure never fails the run.
{
  const s = setup(makeExternalProject({ register: false }));
  fs.appendFileSync(path.join(s.ai, logRel), 'two\n');
  const atHandoff = [];
  const system = () => {
    atHandoff.push(fs.readFileSync(s.copy, 'utf8'));
    throw new Error('no trash available');
  };
  applyRemoveOld(s.p, s.home, makeTrash(system));
  assert.ok(atHandoff.length > 0, 'hand-off was attempted');
  assert.ok(atHandoff.every((t) => t === 'one\ntwo\n'), 'hand-off only after the tail sync');
}

console.log('migrate trash posix tests passed');
