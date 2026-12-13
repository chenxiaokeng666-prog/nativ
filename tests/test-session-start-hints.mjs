import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildSessionContext } from '../src/core/setup/session-context.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-home-'));
process.env.NATIV_HOME = home;
const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-repo-'));
execFileSync('git', ['init', '-q', repo]);

// Unregistered repo: the init hint, and nothing written into the repo.
const before = fs.readdirSync(repo).sort();
const hint = buildSessionContext(repo, {});
assert.match(hint ?? '', /nativ init/);
assert.deepEqual(fs.readdirSync(repo).sort(), before);

// In-tree state: the migrate hint.
fs.mkdirSync(path.join(repo, '.ai'));
fs.writeFileSync(path.join(repo, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [] }));
const legacy = buildSessionContext(repo, {});
assert.match(legacy ?? '', /nativ migrate --auto/);

fs.rmSync(repo, { recursive: true, force: true });
fs.rmSync(home, { recursive: true, force: true });
console.log('session start hints ok');
