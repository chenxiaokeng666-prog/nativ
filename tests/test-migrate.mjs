// migrate: dry-run, copy with a SHA-256 manifest, verify; nothing is deleted. Temp repo, temp home.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';

const project = makeExternalProject({ register: false });
const { repo, home } = project;
const { clearProjectId, readProjectId, readRegistry, LEGACY_DIRS, STATE_NAMES } =
  await import('../src/modules/state/index.ts');
const { migrateDryRun, migrateCopy, migrateVerify } = await import('../src/app/index.ts');

clearProjectId(repo);
const ai = path.join(repo, LEGACY_DIRS.state);
const nativ = path.join(repo, LEGACY_DIRS.settings);
fs.mkdirSync(path.join(ai, 'design'), { recursive: true });
fs.mkdirSync(nativ, { recursive: true });
const plan = (status) => ({ milestones: [{ id: 'm', tasks: [{ id: 't1', status }] }] });
const writePlan = (status) => fs.writeFileSync(path.join(ai, STATE_NAMES.plan.rel), JSON.stringify(plan(status)));
writePlan('pending');
fs.writeFileSync(path.join(ai, 'design', 'a.md'), 'alpha');
fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":1}');
// A junction to elsewhere must be skipped, not followed.
const outside = path.join(project.tmp, 'outside');
fs.mkdirSync(outside);
fs.writeFileSync(path.join(outside, 'secret.txt'), 'nope');
fs.symlinkSync(outside, path.join(ai, 'linked'), 'junction');
const before = fs.readdirSync(ai).sort();

// Dry run lists files and changes nothing (no id assigned).
const listing = migrateDryRun(repo, home);
const names = listing.files.map((f) => `${f.side}/${f.path}`).sort();
assert.deepEqual(names, ['local/config.json', 'state/design/a.md', 'state/master_plan.json']);
assert.equal(listing.totalBytes, listing.files.reduce((s, f) => s + f.size, 0));
assert.deepEqual(listing.blockers, []);
assert.equal(readProjectId(repo), null);
assert.ok(listing.targetDir.startsWith(path.join(home, 'projects')));

// Blockers: dry-run lists them and --copy refuses, copying and registering nothing.
const refuseCopy = (pattern) => {
  assert.match(migrateDryRun(repo, home).blockers.join(), pattern);
  assert.throws(() => migrateCopy(repo, home), pattern);
  assert.equal(readProjectId(repo), null);
  assert.equal(fs.existsSync(path.join(home, 'projects')), false);
};
writePlan('in_progress');
refuseCopy(/Task in progress: t1/);
writePlan('pending');
const wtDir = path.join(repo, LEGACY_DIRS.worktrees, 'task-1');
fs.mkdirSync(wtDir, { recursive: true });
refuseCopy(/worktrees/i);
fs.rmSync(path.join(repo, LEGACY_DIRS.worktrees), { recursive: true });
const queueFile = path.join(nativ, STATE_NAMES.queue.rel);
fs.writeFileSync(queueFile, JSON.stringify({ pid: process.pid, host: 'cli' }));
refuseCopy(/queue is running/);
fs.writeFileSync(queueFile, JSON.stringify({ pid: process.pid, host: 'studio' }));
refuseCopy(/Studio is running/);
fs.rmSync(queueFile);
assert.deepEqual(migrateDryRun(repo, home).blockers, []);
assert.equal(fs.existsSync(queueFile), false);
assert.equal(readProjectId(repo), null);
assert.equal(fs.existsSync(path.join(home, 'projects')), false);

// Copy: id, registry, copied files, manifest with hashes and verified false.
const manifest = migrateCopy(repo, home);
const id = readProjectId(repo);
assert.equal(manifest.projectId, id);
const { readMigrationManifest } = await import('../src/app/migrate.ts');
assert.equal(readMigrationManifest(path.join(home, 'projects', id)).projectId, id);
assert.ok(readRegistry(home)[id]);
const target = path.join(home, 'projects', id);
assert.equal(fs.readFileSync(path.join(target, 'design', 'a.md'), 'utf8'), 'alpha');
assert.equal(fs.readFileSync(path.join(target, 'local', 'config.json'), 'utf8'), '{"x":1}');
assert.ok(!fs.existsSync(path.join(target, 'linked')));
const manifestPath = path.join(target, STATE_NAMES.migration.rel);
const saved = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
assert.equal(saved.verified, false);
assert.equal(saved.files.length, 3);
assert.ok(saved.files.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)));

// Nothing deleted; in-tree folders still win (legacy mode).
assert.deepEqual(fs.readdirSync(ai).sort(), before);
assert.ok(fs.existsSync(path.join(nativ, 'config.json')));
assert.ok(fs.existsSync(path.join(outside, 'secret.txt')));

// Running copy twice is safe.
assert.equal(migrateCopy(repo, home).files.length, 3);

// Verify: exact match sets verified true, and can repeat.
const report = migrateVerify(repo, home);
assert.equal(report.ok, true);
assert.equal(report.checked, 3);
assert.equal(JSON.parse(fs.readFileSync(manifestPath, 'utf8')).verified, true);
assert.equal(migrateVerify(repo, home).ok, true);

// A damaged copy or a changed original makes verify fail and verified false.
fs.writeFileSync(path.join(target, 'design', 'a.md'), 'tampered');
const bad = migrateVerify(repo, home);
assert.equal(bad.ok, false);
assert.match(bad.problems.join(), /design\/a\.md: copy differs/);
assert.equal(JSON.parse(fs.readFileSync(manifestPath, 'utf8')).verified, false);
migrateCopy(repo, home);
fs.writeFileSync(path.join(ai, 'design', 'new.md'), 'added later');
assert.match(migrateVerify(repo, home).problems.join(), /new\.md: not in the copy/);
assert.equal(JSON.parse(fs.readFileSync(manifestPath, 'utf8')).verified, false);

// An unmanaged folder (no .ai/) refuses plainly and changes nothing; a stray .nativ/ points to init.
const bare = makeExternalProject({ register: false });
clearProjectId(bare.repo);
const plainMsg = /keeps no nativ state inside it; nothing to migrate\. Run nativ init\./;
assert.throws(() => migrateDryRun(bare.repo, bare.home), plainMsg);
assert.throws(() => migrateCopy(bare.repo, bare.home), plainMsg);
fs.mkdirSync(path.join(bare.repo, LEGACY_DIRS.settings));
assert.throws(() => migrateCopy(bare.repo, bare.home), /stray \.nativ\/.*nativ init or nativ setup/);
assert.equal(readProjectId(bare.repo), null);
assert.equal(fs.existsSync(path.join(bare.home, 'projects')), false);
bare.cleanup();

for (let i = 0; ; i++) {
  try {
    project.cleanup();
    break;
  } catch (err) {
    assert.ok(err.code === 'EPERM' && i < 5, String(err));
  }
}
console.log('migrate ok');
