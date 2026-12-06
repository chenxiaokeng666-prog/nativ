import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { resolveState, statePath, isStatePath, STATE_NAMES } from '../src/modules/state/index.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'state-paths-'));
fs.mkdirSync(path.join(root, '.ai'));
const loc = resolveState(root);

assert.equal(loc.mode, 'legacy');
assert.equal(loc.projectId, null);
assert.equal(loc.stateDir, path.join(loc.projectRoot, '.ai'));
assert.equal(loc.settingsDir, path.join(loc.projectRoot, '.nativ'));
assert.equal(loc.worktreesDir, path.join(loc.projectRoot, '.worktrees'));

assert.equal(statePath(loc, 'plan'), path.join(loc.stateDir, 'master_plan.json'));
assert.equal(statePath(loc, 'config'), path.join(loc.settingsDir, 'config.json'));
assert.equal(statePath(loc, 'eventsDir'), path.join(loc.settingsDir, 'events'));

assert.equal(isStatePath(loc, statePath(loc, 'dbSchema')), 'contract');
assert.equal(isStatePath(loc, statePath(loc, 'plan')), 'plan');
assert.equal(isStatePath(loc, path.join(loc.stateDir, 'design', 'x.md')), 'contract');
assert.equal(isStatePath(loc, path.join(loc.settingsDir, 'events', 'a.jsonl')), 'record');
assert.equal(isStatePath(loc, path.join(loc.settingsDir, 'keys.local.json')), 'secret');
assert.equal(isStatePath(loc, path.join(loc.projectRoot, 'src', 'a.ts')), null);

const kinds = new Set(['contract', 'plan', 'record', 'settings', 'secret']);
for (const entry of Object.values(STATE_NAMES)) assert.ok(kinds.has(entry.kind));

fs.rmSync(root, { recursive: true, force: true });
console.log('state-paths: ok');
