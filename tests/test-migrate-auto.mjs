// migrate --auto: dry-run, copy, verify in order; stops at the first blocker; never removes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject } from './helpers/external-project.mjs';

process.env.NATIV_PROVIDER_CHILD = '1';

const project = makeExternalProject({ register: false });
const { repo, home } = project;
process.env.NATIV_HOME = home; // backstop: nothing can reach the real nativ home
const { clearProjectId, LEGACY_DIRS, STATE_NAMES } = await import('../src/modules/state/index.ts');
const { migrateAuto } = await import('../src/app/index.ts');

clearProjectId(repo);
const ai = path.join(repo, LEGACY_DIRS.state);
const nativ = path.join(repo, LEGACY_DIRS.settings);
fs.mkdirSync(ai, { recursive: true });
fs.mkdirSync(nativ, { recursive: true });
const planFile = path.join(ai, STATE_NAMES.plan.rel);
const writePlan = (status) => fs.writeFileSync(planFile,
  JSON.stringify({ milestones: [{ id: 'm', tasks: [{ id: 't1', status }] }] }));
fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":1}');
const snapshot = () => [fs.readdirSync(ai).sort(), fs.readdirSync(nativ).sort()];

// A task in progress blocks at the first step: nothing is copied.
writePlan('in_progress');
const before = snapshot();
const blocked = migrateAuto(repo, home);
assert.equal(blocked.stoppedAt, 'dry-run');
assert.deepEqual(blocked.steps.map((s) => s.name), ['dry-run']);
assert.equal(blocked.steps[0].ok, false);
assert.match(blocked.steps[0].detail, /t1/);
assert.equal(blocked.removeOldCommand, null);
assert.equal(fs.existsSync(path.join(home, 'projects')), false);
assert.deepEqual(snapshot(), before);

// Unblocked: all three steps run in order, then it stops short of removal.
writePlan('pending');
const done = migrateAuto(repo, home);
assert.equal(done.stoppedAt, null);
assert.deepEqual(done.steps.map((s) => s.name), ['dry-run', 'copy', 'verify']);
assert.ok(done.steps.every((s) => s.ok));
assert.match(done.removeOldCommand, /migrate --remove-old/);

// The in-tree folders are untouched and still hold their files.
assert.ok(fs.existsSync(planFile));
assert.ok(fs.existsSync(path.join(nativ, 'config.json')));
assert.deepEqual(snapshot(), [['master_plan.json'], ['config.json']]);

// The CLI output tells the user to close agent sessions before --remove-old.
const { runMigrate } = await import('../src/commands/migrate.ts');
const lines = [];
const realLog = console.log;
console.log = (...args) => lines.push(args.join(' '));
try {
  await runMigrate(repo, { auto: true });
} finally {
  console.log = realLog;
}
assert.match(lines.join('\n'), /Close all agent sessions[^\n]*before removing/);

project.cleanup();
console.log('migrate --auto: ok');
// Fails until migrateAuto exists (src/app/migrate.ts).
