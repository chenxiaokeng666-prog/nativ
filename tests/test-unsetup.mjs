// nativ unsetup: plan, typed yes, only nativ's part removed, no-op, refusal, and the human-only policy.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-unsetup-'));
process.env.HOME = process.env.USERPROFILE = path.join(tmp, 'home');
fs.mkdirSync(process.env.HOME, { recursive: true });
const { planSetup } = await import('../src/core/setup/setup-planner.ts');
const { runUnsetup } = await import('../src/commands/unsetup.ts');
const policy = await import('../src/modules/state/command-policy.ts');

const log = console.log;
const err = console.error;
let out = '';
const quiet = () => {
  console.log = (m = '') => { out += `${m}\n`; };
  console.error = (m = '') => { out += `${m}\n`; };
};
const loud = () => { console.log = log; console.error = err; };

function makeProject(name) {
  const root = path.join(tmp, name);
  fs.mkdirSync(root, { recursive: true });
  const plan = planSetup(root, { projectFiles: true, command: 'nativ', clis: ['claude'] });
  for (const [rel, content] of plan.writes) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  }
  return root;
}
const rd = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const has = (root, rel) => fs.existsSync(path.join(root, rel));

async function run(root, io) {
  process.exitCode = 0;
  out = '';
  quiet();
  try { await runUnsetup(root, io); } finally { loud(); }
  const code = process.exitCode;
  process.exitCode = 0;
  return code;
}

// Mixed project: user content next to nativ's.
const mixed = makeProject('mixed');
const mcp = JSON.parse(rd(mixed, '.mcp.json'));
mcp.mcpServers.mine = { command: 'my-server', args: ['--x'] };
fs.writeFileSync(path.join(mixed, '.mcp.json'), JSON.stringify(mcp, null, 2) + '\n');
const settings = JSON.parse(rd(mixed, '.claude/settings.json'));
settings.permissions.allow.push('Bash(my-tool *)');
settings.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-hook.sh' }] });
settings.model = 'opus';
fs.writeFileSync(path.join(mixed, '.claude/settings.json'), JSON.stringify(settings, null, 2) + '\n');
const edited = rd(mixed, '.claude/agents/worker.md') + '\nMy own rule.\n';
fs.writeFileSync(path.join(mixed, '.claude/agents/worker.md'), edited);
const userNote = path.join(mixed, '.claude/agents/mine.md');
fs.writeFileSync(userNote, 'my agent\n');
assert.ok(has(mixed, 'AGENTS.md') && has(mixed, '.claude/agents/verifier.md'));

// A wrong or missing answer changes nothing.
const snapshot = () => ['.mcp.json', '.claude/settings.json', 'AGENTS.md', 'CLAUDE.md', '.claude/agents/verifier.md']
  .map((f) => rd(mixed, f)).join('\0');
const before = snapshot();
for (const answer of ['', 'y', 'Yes', 'no', 'yes please']) {
  const code = await run(mixed, { interactive: true, ask: async () => answer });
  assert.equal(code, 1, `answer "${answer}" refused`);
  assert.equal(snapshot(), before, `answer "${answer}" changed nothing`);
  assert.match(out, /Not confirmed/);
}

// The plan is shown before the question, and a non-interactive run refuses.
let asked = false;
const refusedCode = await run(mixed, { interactive: false, ask: async () => { asked = true; return 'yes'; } });
assert.equal(refusedCode, 1);
assert.equal(asked, false, 'no question without a terminal');
assert.match(out, /\.mcp\.json/);
assert.match(out, /needs an interactive terminal/);
assert.equal(snapshot(), before, 'refusal changed nothing');

// A typed yes removes only nativ's part.
const okCode = await run(mixed, { interactive: true, ask: async () => 'yes' });
assert.equal(okCode, 0);
const mcpAfter = JSON.parse(rd(mixed, '.mcp.json'));
assert.deepEqual(mcpAfter, { mcpServers: { mine: { command: 'my-server', args: ['--x'] } } });
const setAfter = JSON.parse(rd(mixed, '.claude/settings.json'));
assert.deepEqual(setAfter, {
  permissions: { allow: ['Bash(my-tool *)'] },
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'my-hook.sh' }] }] },
  model: 'opus',
});
assert.equal(rd(mixed, '.claude/agents/worker.md'), edited, 'edited agent kept byte for byte');
assert.equal(rd(mixed, '.claude/agents/mine.md'), 'my agent\n');
for (const gone of ['AGENTS.md', 'CLAUDE.md', '.claude/agents/verifier.md', '.claude/agents/architect.md']) {
  assert.equal(has(mixed, gone), false, `${gone} removed`);
}

// A second run finds nothing: the no-op message.
assert.equal(await run(mixed, { interactive: false }), 0);
const clean = path.join(tmp, 'clean');
fs.mkdirSync(clean);
assert.equal(await run(clean, { interactive: false }), 0);
assert.match(out, /Nothing to remove/);

// A project with only nativ files loses them all, and the empty JSON files go too.
const only = makeProject('only');
assert.equal(await run(only, { interactive: true, ask: async () => 'yes' }), 0);
for (const gone of ['.mcp.json', '.claude/settings.json', 'AGENTS.md', 'CLAUDE.md']) {
  assert.equal(has(only, gone), false, `${gone} removed`);
}

// Hooks of the other CLIs: nativ's entries go, the user's stay, nativ-only files vanish.
const others = path.join(tmp, 'others');
fs.mkdirSync(others, { recursive: true });
const all = planSetup(others, {
  projectFiles: true, command: 'nativ', clis: ['codex', 'cursor', 'opencode', 'gemini', 'antigravity'],
});
for (const [rel, content] of all.writes) {
  fs.mkdirSync(path.dirname(path.join(others, rel)), { recursive: true });
  fs.writeFileSync(path.join(others, rel), content);
}
const hookFiles = [
  '.codex/hooks.json', '.gemini/settings.json', '.cursor/hooks.json', '.agents/hooks.json',
  '.opencode/plugins/nativ.js',
];
for (const f of hookFiles) assert.ok(has(others, f), `${f} written by setup`);
const edit = (rel, fn) => {
  const j = JSON.parse(rd(others, rel));
  fn(j);
  fs.writeFileSync(path.join(others, rel), JSON.stringify(j, null, 2) + '\n');
};
const mine = { type: 'command', command: 'my-hook.sh' };
edit('.codex/hooks.json', (j) => j.hooks.PreToolUse.push({ matcher: 'Bash', hooks: [mine] }));
edit('.gemini/settings.json', (j) => { j.theme = 'dark'; });
edit('.cursor/hooks.json', (j) => j.hooks.preToolUse.push({ command: 'my-cursor.sh' }));
edit('.agents/hooks.json', (j) => { j.mine = { enabled: true }; });
assert.equal(await run(others, { interactive: true, ask: async () => 'yes' }), 0);
assert.deepEqual(JSON.parse(rd(others, '.codex/hooks.json')),
  { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [mine] }] } });
assert.deepEqual(JSON.parse(rd(others, '.gemini/settings.json')), { theme: 'dark' });
assert.deepEqual(JSON.parse(rd(others, '.cursor/hooks.json')),
  { version: 1, hooks: { preToolUse: [{ command: 'my-cursor.sh' }] } });
assert.deepEqual(JSON.parse(rd(others, '.agents/hooks.json')), { mine: { enabled: true } });
assert.equal(has(others, '.opencode/plugins/nativ.js'), false, 'opencode plugin removed');

const pure = path.join(tmp, 'pure');
fs.mkdirSync(pure, { recursive: true });
const pureSetup = planSetup(pure, {
  projectFiles: true, command: 'nativ', clis: ['codex', 'cursor', 'opencode', 'gemini', 'antigravity'],
});
for (const [rel, content] of pureSetup.writes) {
  fs.mkdirSync(path.dirname(path.join(pure, rel)), { recursive: true });
  fs.writeFileSync(path.join(pure, rel), content);
}
assert.equal(await run(pure, { interactive: true, ask: async () => 'yes' }), 0);
for (const f of hookFiles) assert.equal(has(pure, f), false, `${f} removed when only nativ's`);

// The command is human only: the deny list and the policy name it.
assert.ok(policy.HUMAN_ONLY_COMMANDS.includes('unsetup'));
const { staticGuard } = await import('../src/core/hooks/static-guard.ts');
for (const command of ['nativ unsetup', 'nativ unsetup --dry-run', 'nativ unsetup ../x']) {
  const payload = { tool_name: 'Bash', tool_input: { command }, cwd: tmp };
  assert.equal(staticGuard(payload)?.kind, 'deny', command);
}
console.log('test-unsetup: ok');
fs.rmSync(tmp, { recursive: true, force: true });
