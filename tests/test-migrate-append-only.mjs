// Append-only logs verify by prefix; the tail is appended; sessions warn.
// Run: node --import tsx tests/test-migrate-append-only.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-append-'));
const home = path.join(tmp, 'home');
const repo = path.join(tmp, 'repo');
fs.mkdirSync(home);
fs.mkdirSync(repo);
process.env.NATIV_HOME = home;

const { migrateCopy, migrateVerify, migrateDryRun, migrateAuto, readMigrationManifest } =
  await import('../src/app/migrate.ts');

execFileSync('git', ['init', '-q'], { cwd: repo });
const write = (rel, text) => {
  const file = path.join(repo, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const age = (file, seconds) => {
  const t = new Date(Date.now() - seconds * 1000);
  fs.utimesSync(file, t, t);
};

const log = write('.nativ/record/events/e.jsonl', 'one\ntwo\n');
const plain = write('.ai/notes.txt', 'stable');
write('.ai/master_plan.json', '{"milestones":[]}');
age(log, 600);

const manifest = migrateCopy(repo, home);
const target = path.join(home, 'projects', manifest.projectId);
const copied = path.join(target, 'local', 'record/events/e.jsonl');

// Growing log still verifies; the tail lands in the copy and the manifest.
fs.appendFileSync(log, 'three\n');
const grown = migrateVerify(repo, home);
assert.equal(grown.ok, true, grown.problems.join('; '));
assert.equal(fs.readFileSync(copied, 'utf8'), 'one\ntwo\nthree\n');
const entry = readMigrationManifest(target).files.find((f) => f.path.endsWith('e.jsonl'));
assert.equal(entry.size, Buffer.byteLength('one\ntwo\nthree\n'));

// A shrunk log fails.
fs.writeFileSync(log, 'on');
assert.equal(migrateVerify(repo, home).ok, false);

// A changed non-log file fails.
fs.writeFileSync(log, 'one\ntwo\nthree\n');
assert.equal(migrateVerify(repo, home).ok, true);
fs.writeFileSync(plain, 'changed');
assert.equal(migrateVerify(repo, home).ok, false);
fs.writeFileSync(plain, 'stable');

// A recently written log warns in dry-run and in auto.
fs.appendFileSync(log, 'four\n');
const warned = migrateDryRun(repo, home).warnings ?? [];
assert.ok(warned.some((w) => /session/i.test(w)), 'dry-run warns about an active session');
const auto = migrateAuto(repo, home);
assert.ok(JSON.stringify(auto).match(/session/i), 'auto warns about an active session');

// A quiet log gives no warning.
age(log, 600);
assert.deepEqual(migrateDryRun(repo, home).warnings ?? [], []);

fs.rmSync(tmp, { recursive: true, force: true });
console.log('test-migrate-append-only: ok');
