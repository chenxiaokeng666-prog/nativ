import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { prepareRelease, publishRelease } = await import(
  pathToFileURL(path.join(repoRoot, 'dist', 'modules', 'release', 'index.js')).href
);

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const tmp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name)));
const write = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

function makeRepo(kind, files = {}) {
  const root = tmp('nativ-relprep-');
  git(root, 'init', '-q');
  git(root, 'config', 'user.email', 't@t.t');
  git(root, 'config', 'user.name', 't');
  const task = {
    id: 'task-1', title: 'Add a thing', description: 'd', assignedSubagent: 'backend',
    dependencies: [], targetFiles: [], status: 'completed', verificationCommand: 'true',
    ...(kind ? { changeKind: kind } : {}),
  };
  const plan = {
    version: '1', projectName: 'p', lastUpdated: 'x', overallStatus: 'in_progress',
    activeMilestoneId: 'm1', milestones: [{ id: 'm1', name: 'm', status: 'in_progress', tasks: [task] }],
  };
  write(root, '.ai/master_plan.json', JSON.stringify(plan));
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'one');
  return root;
}

const pkg = (v) => `{\n  "name": "p",\n  "version": "${v}"\n}\n`;

test('prepare branches, writes version files and changelog, one commit, no tag', () => {
  const root = makeRepo('feature', {
    'package.json': pkg('0.0.0'), VERSION: '0.0.0\n', '.claude-plugin/plugin.json': pkg('0.0.0'),
    'CHANGELOG.md': '# Changelog\n\n## 0.0.0\n\nold\n',
  });
  const res = prepareRelease(root);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.version, '0.1.0');
  assert.equal(res.keptUnreleased, false);
  assert.equal(git(root, 'branch', '--show-current'), 'release/v0.1.0');
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version, '0.1.0');
  assert.equal(fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(), '0.1.0');
  assert.ok(!fs.existsSync(path.join(root, 'plugin')));
  const log = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  assert.match(log, /^# Changelog\n\n## 0\.1\.0 - /);
  assert.ok(log.indexOf('Add a thing') < log.indexOf('old'));
  assert.equal(git(root, 'rev-list', '--count', 'HEAD'), '2');
  assert.equal(git(root, 'tag', '--list'), '');
  assert.equal(git(root, 'status', '--porcelain'), '');
});

test('prepare renames an Unreleased section and adds no release-plan line', () => {
  const root = makeRepo('feature', {
    'package.json': pkg('0.0.0'),
    'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\nProse entry written by hand.\n- Hand written\n\n## 0.0.0\n\nold\n',
  });
  const res = prepareRelease(root);
  assert.equal(res.ok, true);
  assert.equal(res.keptUnreleased, true);
  const log = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  assert.match(log, /^# Changelog\n\n## 0\.1\.0 - \d{4}-\d{2}-\d{2}\n/);
  assert.ok(!/Unreleased/.test(log));
  assert.ok(!log.includes('Add a thing'));
  assert.ok(log.includes('Hand written'));
  assert.ok(log.indexOf('Hand written') < log.indexOf('## 0.0.0'));
});

test('prepare bumps the lockfile and the marketplace entry', () => {
  const lock = JSON.stringify({ name: 'p', version: '0.0.0', packages: { '': { version: '0.0.0' } } });
  const market = JSON.stringify({ plugins: [{ name: 'p', version: '0.0.0' }] });
  const root = makeRepo('feature', {
    'package.json': pkg('0.0.0'), 'package-lock.json': lock,
    '.claude-plugin/marketplace.json': market,
  });
  assert.equal(prepareRelease(root).ok, true);
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
  const bumped = read('package-lock.json');
  assert.equal(bumped.version, '0.1.0');
  assert.equal(bumped.packages[''].version, '0.1.0');
  assert.equal(read('.claude-plugin/marketplace.json').plugins[0].version, '0.1.0');
});

test('prepare fails when the plugin sync check reports drift', () => {
  const root = makeRepo('feature', {
    'package.json': pkg('0.0.0'), 'scripts/sync-plugin.mjs': 'process.exit(1);\n',
  });
  assert.match(prepareRelease(root).error, /out of sync/);
});

test('prepare refuses a dirty tree, unknown kinds, a none bump and disagreeing files', () => {
  const dirty = makeRepo('feature', { 'package.json': pkg('0.0.0') });
  write(dirty, 'x.txt', 'x');
  assert.match(prepareRelease(dirty).error, /uncommitted/);
  assert.match(prepareRelease(makeRepo(null)).error, /no change kind/);
  assert.match(prepareRelease(makeRepo('internal')).error, /No release needed/);
  const split = makeRepo('fix', { 'package.json': pkg('0.0.1'), VERSION: '0.0.2\n' });
  assert.match(prepareRelease(split).error, /disagree/);
  assert.equal(git(split, 'branch', '--show-current') === 'release/v0.0.1', false);
});

test('publish needs a typed yes, tags and pushes; a failed push removes the tag', async () => {
  const root = makeRepo('feature', { 'package.json': pkg('0.0.0') });
  const remote = tmp('nativ-relremote-');
  git(remote, 'init', '-q', '--bare');
  git(root, 'remote', 'add', 'origin', remote);
  assert.equal(prepareRelease(root).ok, true);
  const no = await publishRelease(root, () => {}, async () => false);
  assert.equal(no.ok, false);
  assert.equal(git(root, 'tag', '--list'), '');
  const yes = await publishRelease(root, () => {}, async () => true);
  assert.equal(yes.ok, true);
  assert.equal(yes.tag, 'v0.1.0');
  assert.equal(git(remote, 'tag', '--list'), 'v0.1.0');

  const other = makeRepo('feature', { 'package.json': pkg('0.0.0') });
  git(other, 'remote', 'add', 'origin', path.join(remote, 'missing'));
  assert.equal(prepareRelease(other).ok, true);
  const bad = await publishRelease(other, () => {}, async () => true);
  assert.equal(bad.ok, false);
  assert.match(bad.error, /push failed/);
  assert.equal(git(other, 'tag', '--list'), '');
});
