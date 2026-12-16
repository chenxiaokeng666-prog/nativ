import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applySetup, planSetup } from '../dist/core/setup-assets.js';

console.log('--- Starting agent frontmatter Tests ---');

const ROLES = ['architect', 'worker', 'verifier', 'explorer', 'researcher', 'documenter'];
const TEMPLATES = path.resolve('templates', 'claude-agents');
const OPTS = { command: 'nativ', projectFiles: true };

const project = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-agent-fm-'));
const agentPath = (root, role) => path.join(root, '.claude', 'agents', `${role}.md`);
const agent = (root, role) => fs.readFileSync(agentPath(root, role), 'utf8');
const config = (root, roles) => {
  fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(root, '.nativ'), { recursive: true });
  fs.writeFileSync(path.join(root, '.nativ', 'config.json'), JSON.stringify({ roles }));
};
const agentChanges = (root) =>
  planSetup(root, OPTS).changes.filter((c) => c.path.startsWith('.claude/agents/'));

// Templates carry no model or effort
for (const role of ROLES) {
  const text = fs.readFileSync(path.join(TEMPLATES, `${role}.md`), 'utf8');
  assert.ok(!/^(model|effort):/m.test(text), `${role} template has no model or effort`);
}

// No settings: no model lines, all six written
const plain = project();
applySetup(plain, OPTS);
for (const role of ROLES) assert.ok(!/^(model|effort):/m.test(agent(plain, role)), role);

// Model and effort written for every role, second run changes nothing
const root = project();
const all = Object.fromEntries(ROLES.map((r) => [r, { model: 'opus', effort: 'high' }]));
config(root, all);
applySetup(root, OPTS);
for (const role of ROLES) {
  const text = agent(root, role);
  assert.match(text, /^model: opus$/m, role);
  assert.match(text, /^effort: high$/m, role);
  assert.ok(text.indexOf('model: opus') < text.indexOf('\n---', 4), 'inside frontmatter');
}
assert.ok(agentChanges(root).every((c) => c.action === 'unchanged'), 'second run unchanged');

// Changed setting replaces the line, removal removes it, as an update (not a skip)
config(root, { ...all, worker: { model: 'sonnet' } });
assert.ok(agentChanges(root).every((c) => c.action !== 'skipped'), 'not reported as edited');
applySetup(root, OPTS);
assert.match(agent(root, 'worker'), /^model: sonnet$/m);
assert.ok(!/^effort:/m.test(agent(root, 'worker')));
config(root, {});
applySetup(root, OPTS);
for (const role of ROLES) assert.ok(!/^(model|effort):/m.test(agent(root, role)), role);

// Another provider writes none
const other = project();
config(other, { worker: { provider: 'codex-cli', model: 'gpt-5', effort: 'low' } });
applySetup(other, OPTS);
assert.ok(!/^(model|effort):/m.test(agent(other, 'worker')));

// A model id that is not a plain word is quoted
const quoted = project();
config(quoted, { worker: { model: 'a: b #c' } });
applySetup(quoted, OPTS);
assert.match(agent(quoted, 'worker'), /^model: "a: b #c"$/m);

// A hand-edited file is still skipped
const edited = project();
config(edited, { worker: { model: 'opus' } });
applySetup(edited, OPTS);
fs.appendFileSync(agentPath(edited, 'worker'), '\nmy note\n'.replace(/^/, ''));
const text = agent(edited, 'worker').replace('<!-- nativ', 'x\n<!-- nativ');
fs.writeFileSync(agentPath(edited, 'worker'), text.replace('Implements', 'I implement'));
config(edited, { worker: { model: 'haiku' } });
const skipped = agentChanges(edited).find((c) => c.path.endsWith('worker.md'));
assert.equal(skipped.action, 'skipped');

// An invalid config stops setup before anything is written
const broken = project();
config(broken, { worker: { effort: 'turbo' } });
assert.throws(() => planSetup(broken, OPTS), /effort/);
assert.ok(!fs.existsSync(path.join(broken, '.claude')));

console.log('--- agent frontmatter Tests passed ---');
