// migrate --remove-old: re-verify, trash injected, managed gitignore block only. Temp repo, temp home.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';

const project = makeExternalProject({ register: false });
const { repo, home } = project;
const state = await import('../src/modules/state/index.ts');
const { migrateCopy, planRemoveOld, applyRemoveOld, defaultTrash, makeTrash, moveInto } =
  await import('../src/app/index.ts');
const { isTypedYes } = await import('../src/commands/migrate.ts');
const { applyBlock, removeBlock } = await import('../src/core/setup/gitignore-block.ts');
const { LEGACY_DIRS, STATE_NAMES, clearProjectId, resolveState } = state;

clearProjectId(repo);
const ai = path.join(repo, LEGACY_DIRS.state);
const nativ = path.join(repo, LEGACY_DIRS.settings);
fs.mkdirSync(ai, { recursive: true });
fs.mkdirSync(nativ, { recursive: true });
fs.writeFileSync(path.join(ai, STATE_NAMES.plan.rel), JSON.stringify({ milestones: [] }));
fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":1}');
const mine = 'node_modules/\r\n*.log\r\n';
fs.writeFileSync(path.join(repo, '.gitignore'), applyBlock(mine, ['/a/', '/b/']));

// Block removal keeps user lines exactly, with either line ending.
assert.equal(removeBlock(applyBlock(mine, ['/a/'])), mine);
assert.equal(removeBlock(applyBlock('x\ny\n', ['/a/'])), 'x\ny\n');
assert.equal(removeBlock('no block\n'), 'no block\n');

// Without a verified copy nothing is planned (verify throws), and nothing moves.
assert.throws(() => planRemoveOld(repo, home), /--copy/);
assert.ok(fs.existsSync(ai) && fs.existsSync(nativ));

migrateCopy(repo, home);
// Each blocker makes remove-old refuse with the list, and nothing is moved.
const blockedBy = (pattern) => {
  const refused = planRemoveOld(repo, home);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, pattern);
  assert.ok(fs.existsSync(ai) && fs.existsSync(nativ));
};
const planFile = path.join(ai, STATE_NAMES.plan.rel);
const writePlan = (status) => fs.writeFileSync(planFile,
  JSON.stringify({ milestones: [{ id: 'm', tasks: [{ id: 't1', status }] }] }));
writePlan('in_progress');
blockedBy(/Task in progress: t1/);
fs.writeFileSync(planFile, JSON.stringify({ milestones: [] }));
const wtDir = path.join(repo, LEGACY_DIRS.worktrees);
fs.mkdirSync(path.join(wtDir, 'task-1'), { recursive: true });
blockedBy(/worktrees/i);
fs.rmSync(wtDir, { recursive: true });
const queueFile = path.join(nativ, STATE_NAMES.queue.rel);
fs.writeFileSync(queueFile, JSON.stringify({ pid: process.pid, host: 'cli' }));
blockedBy(/queue is running/);
fs.writeFileSync(queueFile, JSON.stringify({ pid: process.pid, host: 'studio' }));
blockedBy(/Studio is running/);
fs.rmSync(queueFile);

// A change after the copy fails the re-verify; everything stays in place.
fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":2}');
const bad = planRemoveOld(repo, home);
assert.equal(bad.ok, false);
assert.throws(() => applyRemoveOld(bad, home, () => assert.fail('trash must not run')));
assert.ok(fs.existsSync(ai) && fs.existsSync(nativ));
assert.equal(resolveState(repo, { home }).mode, 'legacy');
fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":1}');

// A good plan lists both folders; the injected trash gets them, the real one is never used.
const plan = planRemoveOld(repo, home);
assert.equal(plan.ok, true);
assert.deepEqual(plan.paths, [ai, nativ]);
let trashed = { paths: [] };
const before = fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
applyRemoveOld(plan, home, (paths, id) => {
  trashed = { paths: trashed.paths.concat(paths), id };
  paths.forEach((p) => fs.rmSync(p, { recursive: true, force: true }));
});
assert.deepEqual(trashed.paths, [ai, nativ]);
assert.equal(fs.readFileSync(path.join(repo, '.gitignore'), 'utf8'), before);
const after = resolveState(repo, { home });
assert.equal(after.mode, 'external');
assert.ok(fs.existsSync(path.join(after.stateDir, STATE_NAMES.plan.rel)));

// The fallback moves to <home>/trash/<id>/<timestamp>/ and keeps the contents.
const stray = path.join(project.tmp, 'stray');
fs.mkdirSync(stray);
fs.writeFileSync(path.join(stray, 'f.txt'), 'kept');
makeTrash(() => false)([stray], 'pid', home);
const [stamp] = fs.readdirSync(path.join(home, 'trash', 'pid'));
assert.equal(fs.readFileSync(path.join(home, 'trash', 'pid', stamp, 'stray', 'f.txt'), 'utf8'), 'kept');
assert.equal(fs.existsSync(stray), false);
assert.equal(typeof defaultTrash, 'function');

// Across drives a failed copy keeps the original; the original goes only after the copy exists.
const exdev = () => Object.assign(new Error('cross-device'), { code: 'EXDEV' });
const keep = path.join(project.tmp, 'keep');
fs.mkdirSync(keep);
fs.writeFileSync(path.join(keep, 'f.txt'), 'safe');
const failing = { rename: () => { throw exdev(); }, copy: () => { throw new Error('disk full'); } };
assert.throws(() => moveInto(keep, path.join(project.tmp, 'dest1'), failing), /disk full/);
assert.equal(fs.readFileSync(path.join(keep, 'f.txt'), 'utf8'), 'safe');
const silent = { rename: failing.rename, copy: () => {} };
assert.throws(() => moveInto(keep, path.join(project.tmp, 'dest2'), silent), /original was kept/);
assert.ok(fs.existsSync(keep));
const copying = { rename: failing.rename, copy: (from, to) => fs.cpSync(from, to, { recursive: true }) };
moveInto(keep, path.join(project.tmp, 'dest3'), copying);
assert.equal(fs.readFileSync(path.join(project.tmp, 'dest3', 'keep', 'f.txt'), 'utf8'), 'safe');
assert.equal(fs.existsSync(keep), false);

// Only the exact typed word "yes" proceeds.
for (const no of ['y', 'Y', 'YES', 'Yes', '', '  ', 'yes please', 'yess', 'no']) {
  assert.equal(isTypedYes(no), false, no);
}
for (const ok of ['yes', ' yes ', 'yes\n']) assert.equal(isTypedYes(ok), true);

// Policy: the option is human-only.
assert.ok(state.HUMAN_ONLY_OPTIONS.some((o) => o.command === 'migrate' && o.flag === '--remove-old'));

for (let i = 0; i < 5; i++) {
  try { project.cleanup(); break; } catch (e) { if (e.code !== 'EPERM' || i === 4) throw e; }
}
// An unmanaged folder is refused plainly by --remove-old, and nothing is touched.
const bare = makeExternalProject({ register: false });
state.clearProjectId(bare.repo);
const refused = planRemoveOld(bare.repo, bare.home);
assert.equal(refused.ok, false);
assert.match(refused.reason, /keeps no nativ state inside it; nothing to migrate\. Run nativ init\./);
fs.mkdirSync(path.join(bare.repo, '.nativ'));
assert.match(planRemoveOld(bare.repo, bare.home).reason, /nativ init or nativ setup/);
assert.ok(fs.existsSync(path.join(bare.repo, '.nativ')));
bare.cleanup();

console.log('migrate-cleanup tests passed');
