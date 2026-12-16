import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { applySetup, planSetup } from '../dist/core/setup/setup-planner.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-noproj-'));
const has = (root, rel) => fs.existsSync(path.join(root, rel));
const claudeFiles = [
  '.mcp.json', '.claude/settings.json', '.claude/agents', 'CLAUDE.md', 'AGENTS.md', 'GEMINI.md',
];
// An empty home keeps the developer's own Claude settings out of the plugin check.
const opts = { command: 'nativ', hasBinary: () => true, home: tmp() };

// Claude only: no project files, and the plugin install step is printed.
const root = tmp();
const result = applySetup(root, opts);
for (const rel of claudeFiles) assert.equal(has(root, rel), false, `${rel} not written`);
// Only the state config (written through the state module) may change.
const written = result.changes.filter((c) => c.action === 'created' || c.action === 'updated');
assert.deepEqual(written.filter((c) => !c.path.endsWith('config.json')), []);
assert.equal(has(root, '.gitignore'), false, 'no .gitignore without nativ project files');
assert.ok(result.warnings.some((w) => /\/plugin install/.test(w)), 'prints the plugin install step');

// An existing project is not touched.
const old = tmp();
fs.writeFileSync(path.join(old, 'CLAUDE.md'), 'mine\n');
fs.writeFileSync(path.join(old, '.mcp.json'), '{"mcpServers":{}}\n');
applySetup(old, opts);
assert.equal(fs.readFileSync(path.join(old, 'CLAUDE.md'), 'utf8'), 'mine\n');
assert.equal(fs.readFileSync(path.join(old, '.mcp.json'), 'utf8'), '{"mcpServers":{}}\n');
assert.equal(has(old, '.claude/settings.json'), false);

// Other CLIs still get their own files, and still no Claude files.
const other = tmp();
applySetup(other, { ...opts, clis: ['gemini', 'codex', 'antigravity'] });
for (const rel of ['.gemini/settings.json', '.codex/hooks.json', '.agents/hooks.json', 'AGENTS.md']) {
  assert.ok(has(other, rel), `${rel} written for other CLIs`);
}
for (const rel of ['.mcp.json', '.claude/settings.json', 'CLAUDE.md']) {
  assert.equal(has(other, rel), false, `${rel} not written`);
}

// Opt-in keeps the old Claude project files.
const legacy = tmp();
applySetup(legacy, { ...opts, projectFiles: true });
for (const rel of ['.mcp.json', '.claude/settings.json', 'CLAUDE.md', 'AGENTS.md']) {
  assert.ok(has(legacy, rel), `${rel} written with projectFiles`);
}
assert.equal(planSetup(legacy, { ...opts, projectFiles: true }).warnings.some((w) => /\/plugin install/.test(w)), false);

// An unmanaged git repo: settings go to the notes folder, git is kept quiet through the exclude file.
const repo = tmp();
assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
applySetup(repo, { ...opts, clis: ['codex'] });
assert.equal(has(repo, '.gitignore'), false, 'no nativ block in .gitignore');
assert.equal(has(repo, '.nativ'), false, 'no .nativ/ in an unmanaged repo');
const exclude = fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8');
assert.ok(exclude.includes('/.codex/hooks.json'), 'exclude lists the generated file');
assert.equal(planSetup(repo, { ...opts, clis: ['codex'] }).writes.size, 0, 'replan plans nothing');

// A folder with .ai/ keeps the old in-tree setup.
const ai = tmp();
fs.mkdirSync(path.join(ai, '.ai'));
applySetup(ai, { ...opts, clis: ['codex'] });
assert.ok(has(ai, '.nativ/config.json'), 'legacy keeps .nativ/config.json');
assert.ok(fs.readFileSync(path.join(ai, '.gitignore'), 'utf8').includes('nativ'), 'legacy keeps the block');

// No git: no ignore block and no .git folder.
const bare = tmp();
applySetup(bare, { ...opts, clis: ['codex'] });
assert.equal(has(bare, '.gitignore'), false);
assert.equal(has(bare, '.git'), false);

console.log('setup no project files: ok');
