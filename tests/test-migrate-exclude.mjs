// migrate --remove-old leaves .gitignore alone and hides provider files via .git/info/exclude.
// Temp repo, temp home; the real trash and home are never used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';

const project = makeExternalProject({ register: false });
const { repo, home } = project;
process.env.NATIV_HOME = home;
const { LEGACY_DIRS, STATE_NAMES, clearProjectId } = await import('../src/modules/state/index.ts');
const { migrateCopy, planRemoveOld, applyRemoveOld } = await import('../src/app/index.ts');
const { applyBlock } = await import('../src/core/setup/gitignore-block.ts');

// Each run removes the legacy folders, so every run starts from a fresh legacy project.
const seedLegacy = () => {
  clearProjectId(repo);
  const ai = path.join(repo, LEGACY_DIRS.state);
  const nativ = path.join(repo, LEGACY_DIRS.settings);
  fs.mkdirSync(ai, { recursive: true });
  fs.mkdirSync(nativ, { recursive: true });
  fs.writeFileSync(path.join(ai, STATE_NAMES.plan.rel), JSON.stringify({ milestones: [] }));
  fs.writeFileSync(path.join(nativ, 'config.json'), '{"x":1}');
};

// Provider files that exist in the project.
const files = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.mcp.json', '.claude/agents/worker.md'];
for (const f of files) {
  fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
  fs.writeFileSync(path.join(repo, f), 'x\n');
}
const gitignore = path.join(repo, '.gitignore');
fs.writeFileSync(gitignore, applyBlock('node_modules/\n', ['/.ai/', '/.nativ/']));
git(repo, 'add', '.gitignore');
git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'ignore');
const before = fs.readFileSync(gitignore);

const removeOld = () => {
  seedLegacy();
  migrateCopy(repo, home);
  const plan = planRemoveOld(repo, home);
  assert.equal(plan.ok, true);
  const lines = [];
  const log = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  let result;
  try {
    result = applyRemoveOld(plan, home, (paths) => {
      paths.forEach((p) => fs.rmSync(p, { recursive: true, force: true }));
    });
  } finally {
    console.log = log;
  }
  return `${lines.join('\n')}\n${typeof result === 'string' ? result : JSON.stringify(result ?? '')}`;
};
const output = removeOld();

// .gitignore is byte-identical and git sees it as unmodified.
assert.ok(before.equals(fs.readFileSync(gitignore)));
assert.equal(git(repo, 'status', '--porcelain', '--', '.gitignore').trim(), '');

// Provider files are excluded locally and not untracked.
const excludePath = path.join(repo, '.git', 'info', 'exclude');
const exclude = fs.readFileSync(excludePath, 'utf8').split(/\r?\n/);
const status = git(repo, 'status', '--porcelain', '-uall');
for (const f of files) {
  assert.ok(exclude.some((l) => l.replace(/^\//, '') === f), `${f} listed in exclude`);
  assert.ok(!status.includes(f), `${f} not untracked`);
}

// A second run adds no duplicate lines.
const once = fs.readFileSync(excludePath, 'utf8');
removeOld();
assert.equal(fs.readFileSync(excludePath, 'utf8'), once);

// A linked worktree writes to the common git dir.
const linked = path.join(project.tmp, 'linked');
git(repo, 'worktree', 'add', '-q', linked, '-b', 'linked-branch');
fs.writeFileSync(path.join(linked, 'GEMINI.md'), 'y\n');
removeOld();
assert.equal(fs.readFileSync(excludePath, 'utf8'), once);
assert.equal(fs.existsSync(path.join(linked, '.git', 'info')), false);

// The output explains the .gitignore block can go in a normal commit.
assert.match(output, /\.gitignore/);
assert.match(output, /normal commit/);
assert.match(output, /whole team/);

for (let i = 0; i < 5; i++) {
  try { project.cleanup(); break; } catch (e) { if (e.code !== 'EPERM' || i === 4) throw e; }
}
console.log('migrate-exclude tests passed');
