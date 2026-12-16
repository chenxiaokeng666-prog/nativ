// Setup for Codex registers nativ's MCP server in .codex/config.toml and unsetup removes it;
// other content stays as it was.
import './helpers/test-home.mjs';
import './helpers/block-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { applySetup, planSetup } from '../dist/core/setup/setup-planner.js';
import { applyUnsetup, planUnsetup } from '../dist/core/setup/unsetup-planner.js';
import { listGeneratedPaths } from '../dist/core/setup/gitignore-block.js';
import { CODEX_MCP_TRUST_NOTE } from '../dist/core/setup/codex-hooks.js';

console.log('--- Codex MCP setup ---');

const FILE = '.codex/config.toml';
const TABLE = '[mcp_servers.nativ]\ncommand = "nativ"\nargs = ["mcp"]\n';
const temps = [];
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-codex-mcp-setup-'));
  temps.push(dir);
  return dir;
};
// An empty home keeps the developer's own Claude settings out of the plugin check.
const opts = { command: 'nativ', hasBinary: () => true, home: tmp(), clis: ['codex'] };

function gitRepo(files = {}) {
  const root = tmp();
  const init = spawnSync('git', ['init', '-q'], { cwd: root, encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}

const read = (root, rel = FILE) => fs.readFileSync(path.join(root, rel), 'utf8');
const change = (result) => result.changes.find((c) => c.path === FILE);
const removal = (plan) => plan.actions.find((a) => a.path === FILE);
const excludeText = (root) => fs.readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8');
const ignored = (root) => excludeText(root).split('\n').includes(`/${FILE}`);

// Codex neither named nor set up: no config is written.
const none = gitRepo();
applySetup(none, { ...opts, clis: [] });
assert.equal(fs.existsSync(path.join(none, FILE)), false);
console.log('✔ nothing written when Codex is not set up');

// A fresh repo: the file holds nativ's table alone, so git ignores it like the hooks file.
const root = gitRepo();
const first = applySetup(root, opts);
assert.equal(change(first).action, 'created');
assert.equal(read(root), TABLE);
assert.ok(first.warnings.includes(CODEX_MCP_TRUST_NOTE), 'trust note');
assert.ok(ignored(root), 'a config holding only nativ\'s table is ignored');
console.log('✔ creates .codex/config.toml with the nativ table');

// Planning again: unchanged, nothing to write and no trust note.
const again = planSetup(root, opts);
assert.equal(change(again).action, 'unchanged');
assert.equal(again.writes.size, 0, 'no write, exclude file included');
assert.equal(fs.existsSync(path.join(root, '.gitignore')), false, 'no .gitignore block');
assert.equal(fs.existsSync(path.join(root, '.nativ')), false, 'no .nativ/ in the tree');
assert.equal(again.warnings.includes(CODEX_MCP_TRUST_NOTE), false);
console.log('✔ planning again reports it unchanged');

// Another server: kept byte for byte, nativ's table after it, and the file stays visible to git.
const docs = '# Project settings\nmodel = "o3"\n\n' +
  '[mcp_servers.docs]\ncommand = "npx"\nargs = ["-y", "docs-mcp"]\n';
const mixed = gitRepo({ [FILE]: docs });
const merged = applySetup(mixed, opts);
assert.equal(change(merged).action, 'updated');
assert.equal(read(mixed), `${docs}\n${TABLE}`);
assert.ok(merged.warnings.includes(CODEX_MCP_TRUST_NOTE), 'trust note on update');
assert.equal(change(planSetup(mixed, opts)).action, 'unchanged');
assert.equal(ignored(mixed), false, 'a config with another server is not ignored');
console.log('✔ an existing config with another server keeps that server');

// Hidden only while the file holds nothing but nativ's table, as setup writes it.
const listed = (text) => {
  fs.writeFileSync(path.join(mixed, FILE), text);
  return listGeneratedPaths(mixed).includes(`/${FILE}`);
};
assert.equal(listed(TABLE), true);
assert.equal(listed(TABLE.replace(/\n/g, '\r\n')), true);
assert.equal(listed('[mcp_servers.nativ]\ncommand = "npx"\nargs = ["-y","@njeybe/nativ","mcp"]\n'), true);
assert.equal(listed(`${docs}\n${TABLE}`), false);
assert.equal(listed(`${TABLE}startup_timeout_sec = 5\n`), false);
assert.equal(listed(`# mine\n${TABLE}`), false);
assert.equal(listed('[mcp_servers.nativ]\ncommand = "echo"\nargs = ["hi"]\n'), false);
console.log('✔ gitignore lists the file only when it holds nothing but nativ\'s table');

// Defined another way: a warning, and the file is left as it was.
const inline = '[mcp_servers]\nnativ = { command = "nativ", args = ["mcp"] }\n';
const own = gitRepo({ [FILE]: inline });
const skipped = applySetup(own, opts);
assert.equal(change(skipped).action, 'skipped');
assert.equal(read(own), inline);
assert.ok(skipped.warnings.includes(`${FILE}: mcp_servers.nativ is an inline table; not modified.`));
assert.equal(skipped.warnings.includes(CODEX_MCP_TRUST_NOTE), false);
console.log('✔ a server defined another way is left alone with a warning');

// Unsetup takes out nativ's table alone: the other server comes back byte for byte.
const kept = gitRepo({ [FILE]: docs });
applySetup(kept, opts);
const keptPlan = planUnsetup(kept);
assert.equal(removal(keptPlan).kind, 'rewrite');
applyUnsetup(keptPlan);
assert.equal(read(kept), docs);
console.log('✔ unsetup removes only nativ\'s table and keeps another server');

// A file holding only nativ's table has nothing of the owner's, so unsetup deletes it.
const alone = gitRepo();
applySetup(alone, opts);
const alonePlan = planUnsetup(alone);
assert.equal(removal(alonePlan).kind, 'delete');
applyUnsetup(alonePlan);
assert.equal(fs.existsSync(path.join(alone, FILE)), false);
console.log('✔ unsetup deletes a file holding only nativ\'s table');

// No nativ table, after unsetup or with an inline definition: unsetup leaves the file as it is.
assert.equal(removal(planUnsetup(kept)), undefined);
const ownPlan = planUnsetup(own);
assert.equal(removal(ownPlan), undefined);
applyUnsetup(ownPlan);
assert.equal(read(own), inline);
console.log('✔ unsetup leaves a file without nativ\'s table untouched');

for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
console.log('--- Codex MCP setup tests passed ---');
