// where and forget: report, refusals and removal, on temp repos and a temp NATIV_HOME.
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'where-forget-'));
const home = path.join(tmp, 'home');
fs.mkdirSync(home);
process.env.NATIV_HOME = home;
const { ensureProjectId, registerProject, readProjectId, readRegistry } =
  await import('../src/modules/state/index.ts');
const { whereReport, planForget, applyForget } = await import('../src/app/index.ts');
const policy = await import('../src/modules/state/command-policy.ts');

const git = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: 'pipe' });
const repo = path.join(tmp, 'repo');
fs.mkdirSync(repo);
git(repo, 'init', '-q');
git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'first');
fs.writeFileSync(path.join(repo, 'keep.txt'), 'work');

// Legacy mode: where reports it, forget refuses and an in-tree .ai survives.
fs.mkdirSync(path.join(repo, '.ai'));
fs.writeFileSync(path.join(repo, '.ai', 'x.json'), '{}');
const legacy = whereReport(repo, home);
assert.equal(legacy.mode, 'legacy');
assert.equal(legacy.projectId, null);
assert.equal(legacy.legacyFolderExists, true);
assert.equal(planForget(repo, home).ok, false);
assert.ok(fs.existsSync(path.join(repo, '.ai', 'x.json')));
fs.rmSync(path.join(repo, '.ai'), { recursive: true });

// Unmanaged folder: not set up, forget refuses, a stray id for another folder is explained.
const bare = whereReport(repo, home);
assert.equal(bare.mode, 'unmanaged');
assert.ok(bare.notesDir.startsWith(path.join(home, 'projects')));
assert.equal(bare.registryNote, undefined);
const noForget = planForget(repo, home);
assert.equal(noForget.ok, false);
assert.equal(noForget.reason, 'This folder is not a nativ project; nothing to forget.');
const other = path.join(tmp, 'other');
fs.mkdirSync(other);
git(other, 'init', '-q');
git(other, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'first');
const otherId = ensureProjectId(other);
registerProject(home, otherId, other);
git(repo, 'config', 'nativ.projectId', otherId);
const copyNote = whereReport(repo, home).registryNote;
assert.match(copyNote, /--new-id/);
fs.rmSync(other, { recursive: true, force: true });
assert.match(whereReport(repo, home).registryNote, /nativ init` to reconnect/);
git(repo, 'config', '--unset', 'nativ.projectId');

// External mode.
const id = ensureProjectId(repo);
registerProject(home, id, repo);
const state = path.join(home, 'projects', id);
fs.mkdirSync(path.join(state, 'local'), { recursive: true });
const planFile = path.join(state, 'master_plan.json');
const task = (status) => ({ id: 't1', status });
const writePlan = (status) => fs.writeFileSync(planFile, JSON.stringify({ milestones: [{ id: 'm', tasks: [task(status)] }] }));
writePlan('in_progress');
const ext = whereReport(repo, home);
assert.equal(ext.mode, 'external');
assert.equal(ext.projectId, id);
assert.ok(ext.sizeBytes > 0);

const busy = planForget(repo, home);
assert.equal(busy.ok, false);
assert.match(busy.reason, /in progress/);
writePlan('pending');

// A worktree folder blocks forget.
const wt = path.join(home, 'worktrees', id, 'task-1');
fs.mkdirSync(wt, { recursive: true });
const blocked = planForget(repo, home);
assert.equal(blocked.ok, false);
assert.match(blocked.reason, /Worktrees/);
fs.rmSync(path.join(home, 'worktrees', id), { recursive: true });

const plan = planForget(repo, home);
assert.equal(plan.ok, true);
applyForget(plan, home);
assert.equal(fs.existsSync(state), false);
assert.equal(readProjectId(repo), null);
assert.equal(readRegistry(home)[id], undefined);
assert.equal(fs.readFileSync(path.join(repo, 'keep.txt'), 'utf8'), 'work');

assert.ok(policy.HUMAN_ONLY_COMMANDS.includes('forget'));
assert.ok(!policy.HUMAN_ONLY_COMMANDS.includes('where'));

fs.rmSync(tmp, { recursive: true, force: true });
console.log('where forget ok');
