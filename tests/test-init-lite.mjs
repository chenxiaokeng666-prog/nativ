import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/tools/init.ts';
import { loadSettings } from '../src/core/settings/load.ts';
import { runParts } from '../src/commands/parts.ts';
import { readProjectId } from '../src/modules/state/project-id.ts';
import { planStore } from '../src/modules/plan/index.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-lite-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.NATIV_HEADLESS = '1';
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-lite-'));
const has = (root, rel) => fs.existsSync(path.join(root, rel));
const opts = { detectBinary: () => false, legacyState: true };
const log = console.log;
console.log = () => {};

const lite = fresh();
const run = initProject(lite, { ...opts, lite: true });
assert.equal(run.failed, false);
assert.ok(has(lite, '.ai'), 'legacyState creates .ai/');
assert.equal(readProjectId(lite), null, 'legacyState registers no id');
assert.ok(run.lines.some((l) => /Lite mode/.test(l)), 'tells the user it is lite');

// Creates: an empty plan and parts: [].
const plan = JSON.parse(fs.readFileSync(planStore.planStorePath(lite), 'utf8'));
assert.deepEqual(plan.milestones, []);
assert.deepEqual(loadSettings(lite).parts, []);

// Never creates: contracts, design files, role guides, Claude and directive files.
const never = [
  '.ai/db_schema.json', '.ai/api_contracts.json', '.ai/ui_specs.md',
  '.mcp.json', '.claude', 'CLAUDE.md', 'AGENTS.md', 'GEMINI.md',
];
for (const rel of never) assert.equal(has(lite, rel), false, `${rel} not written`);

assert.deepEqual(fs.readdirSync(path.join(lite, '.ai/subagents')), [], 'no role guides');

// A later full init on the lite project still works and adds the contracts.
const again = initProject(lite, { ...opts, force: true });
assert.equal(again.failed, false);
assert.ok(has(lite, '.ai/db_schema.json'), 'full init adds the contracts');

// Upgrade path: parts on adds the missing templates.
const up = fresh();
initProject(up, { ...opts, lite: true });
runParts('on', 'contracts', up);
assert.ok(loadSettings(up).parts.includes('contracts'));
assert.ok(has(up, '.ai/db_schema.json'), 'contracts template added');
assert.ok(has(up, '.ai/api_contracts.json'), 'api contracts template added');

// Full init is unchanged: every part on, no lite message.
const full = fresh();
const fullRun = initProject(full, opts);
assert.equal(fullRun.lines.some((l) => /Lite mode/.test(l)), false);
assert.ok(loadSettings(full).parts.length > 0);
console.log = log;
console.log('test-init-lite: ok');
