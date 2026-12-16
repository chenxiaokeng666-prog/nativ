// A stray .nativ/ no longer keeps init's state in the repo: bootstrap moves it into the external
// local/ folder by name. Temp repos and a temp nativ home; imports dist/, so build first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-stray-'));
const home = path.join(tmp, 'home');
process.env.NATIV_HOME = home;
const { bootstrapState, resolveState, adoptNotes, unmanagedNotesDir, LEGACY_DIRS } = await import('../dist/modules/state/index.js');

function freshRepo(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

// What setup and local bookkeeping leave behind before init.
function writeStray(repo) {
  const stray = path.join(repo, LEGACY_DIRS.settings);
  fs.mkdirSync(path.join(stray, 'events'), { recursive: true });
  fs.writeFileSync(path.join(stray, 'config.json'), '{}\n');
  fs.writeFileSync(path.join(stray, 'events', 'a.jsonl'), '{}\n');
  return stray;
}

try {
  // No .ai/: both entries move under <home>/projects/<id>/local/ and .nativ/ is removed.
  const repo = freshRepo('stray');
  const stray = writeStray(repo);
  const boot = bootstrapState({ root: repo, home });
  assert.equal(boot.status, 'new');
  assert.deepEqual([...boot.moved].sort(), ['config.json', 'events']);
  assert.deepEqual(boot.kept, []);
  const local = path.join(home, 'projects', boot.id, 'local');
  assert.ok(fs.existsSync(path.join(local, 'config.json')), 'config.json was not moved');
  assert.ok(fs.existsSync(path.join(local, 'events', 'a.jsonl')), 'events/a.jsonl was not moved');
  assert.equal(fs.existsSync(stray), false, '.nativ/ is still in the repo');
  assert.equal(fs.existsSync(path.join(repo, LEGACY_DIRS.state)), false, '.ai/ was created');
  assert.equal(resolveState(repo, { home }).mode, 'external');

  // A taken name stays behind and the file in local/ is untouched; the leftover stays external.
  fs.mkdirSync(stray);
  fs.writeFileSync(path.join(stray, 'config.json'), 'stray\n');
  fs.writeFileSync(path.join(stray, 'test-timings.json'), '{}\n');
  fs.writeFileSync(path.join(local, 'config.json'), 'external\n');
  const again = bootstrapState({ root: repo, home });
  assert.equal(again.status, 'same');
  assert.deepEqual(again.moved, ['test-timings.json']);
  assert.deepEqual(again.kept, ['config.json']);
  assert.equal(fs.readFileSync(path.join(local, 'config.json'), 'utf8'), 'external\n');
  assert.ok(fs.existsSync(path.join(stray, 'config.json')), 'the kept entry was removed');
  assert.equal(resolveState(repo, { home }).mode, 'external');

  // With .ai/ present nothing moves and the project stays legacy.
  const legacy = freshRepo('legacy');
  fs.mkdirSync(path.join(legacy, LEGACY_DIRS.state));
  const legacyStray = writeStray(legacy);
  const inTree = bootstrapState({ root: legacy, home });
  assert.equal(inTree.status, 'in-tree');
  assert.equal(inTree.moved, undefined);
  assert.ok(fs.existsSync(path.join(legacyStray, 'config.json')), 'config.json left a legacy repo');
  assert.ok(fs.existsSync(path.join(legacyStray, 'events', 'a.jsonl')), 'events left a legacy repo');
  assert.equal(resolveState(legacy, { home }).mode, 'legacy');
  // Legacy layout: notes move into .ai/ and .nativ/ the same way.
  const old = freshRepo('legacy-notes');
  const notes = unmanagedNotesDir(old, home);
  fs.mkdirSync(path.join(notes, 'local'), { recursive: true });
  fs.writeFileSync(path.join(notes, 'inbox.json'), '[]\n');
  fs.writeFileSync(path.join(notes, 'local', 'config.json'), '{}\n');
  const ai = path.join(old, LEGACY_DIRS.state);
  fs.mkdirSync(ai);
  const result = adoptNotes(old, home, ai, path.join(old, LEGACY_DIRS.settings));
  assert.deepEqual(result.kept, []);
  assert.ok(fs.existsSync(path.join(ai, 'inbox.json')));
  assert.ok(fs.existsSync(path.join(old, LEGACY_DIRS.settings, 'config.json')));
  assert.equal(fs.existsSync(notes), false);
  // nativ setup moves a stray .nativ/ the same way, keeps its settings, and honors --dry-run.
  const { runSetup } = await import('../dist/commands/setup.js');
  const quiet = { quiet: true, interactive: false, home: path.join(tmp, 'userhome') };
  const viaSetup = freshRepo('via-setup');
  const setupStray = writeStray(viaSetup);
  fs.writeFileSync(path.join(setupStray, 'config.json'), '{"enforcement":"block"}\n');
  await runSetup(viaSetup, { ...quiet, dryRun: true });
  assert.ok(fs.existsSync(path.join(setupStray, 'config.json')), 'dry run moved a file');
  await runSetup(viaSetup, quiet);
  assert.equal(fs.existsSync(setupStray), false, 'setup left .nativ/ in the repo');
  const notesLocal = resolveState(viaSetup, { home }).settingsDir;
  assert.ok(fs.existsSync(path.join(notesLocal, 'events', 'a.jsonl')), 'events was not moved');
  const moved = JSON.parse(fs.readFileSync(path.join(notesLocal, 'config.json'), 'utf8'));
  assert.equal(moved.enforcement, 'block', 'moved settings were lost');
  const legacySetup = freshRepo('legacy-setup');
  fs.mkdirSync(path.join(legacySetup, LEGACY_DIRS.state));
  const legacySetupStray = writeStray(legacySetup);
  await runSetup(legacySetup, quiet);
  assert.ok(fs.existsSync(path.join(legacySetupStray, 'events', 'a.jsonl')), 'setup moved a legacy .nativ/');
  // init prints what it moved and warns about what it left behind.
  const { initProject } = await import('../dist/tools/init.js');
  const viaInit = freshRepo('via-init');
  const initId = bootstrapState({ root: viaInit, home }).id;
  const initLocal = path.join(home, 'projects', initId, 'local');
  fs.mkdirSync(initLocal, { recursive: true });
  fs.writeFileSync(path.join(initLocal, 'config.json'), '{}\n');
  const initStray = path.join(viaInit, LEGACY_DIRS.settings);
  fs.mkdirSync(initStray);
  fs.writeFileSync(path.join(initStray, 'config.json'), '{"stray":true}\n');
  fs.writeFileSync(path.join(initStray, 'test-timings.json'), '{}\n');
  const run = initProject(viaInit, { detectBinary: () => false });
  assert.equal(run.failed, false, run.errors.join('\n'));
  const text = run.lines.join('\n');
  assert.match(text, /Moved from \.nativ\/ to .*: test-timings\.json/, 'init did not report the move');
  assert.match(text, /Still in \.nativ\/: config\.json/, 'init did not warn about the kept entry');
  console.log('init stray settings: ok');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
