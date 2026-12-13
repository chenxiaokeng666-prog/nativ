// The git exclude writer: common-dir aware, idempotent, removes only its own block.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

// Map .js specifiers to the .ts sources so no build is needed.
const hook = 'export async function resolve(s,c,n){try{return await n(s,c)}catch(e){if(s.endsWith(".js"))return n(s.slice(0,-3)+".ts",c);throw e}}';
register('data:text/javascript,'+encodeURIComponent(hook));
const { git, makeExternalProject } = await import('./helpers/external-project.mjs');
const { writeExcludeBlock, removeExcludeBlock, excludeFilePath } =
  await import('../src/core/setup/git-exclude.ts');
const { BLOCK_START } = await import('../src/core/setup/gitignore-block.ts');
const { applySetup } = await import('../src/core/setup/setup-planner.ts');

const opts = { command: 'nativ', hasBinary: () => true };
const providerFiles = {
  codex: ['AGENTS.md', '.codex/hooks.json'],
  gemini: ['AGENTS.md', 'GEMINI.md', '.gemini/settings.json'],
  antigravity: ['AGENTS.md', 'GEMINI.md', '.agents/hooks.json'],
};
const claudeFiles = ['.mcp.json', '.claude', 'CLAUDE.md', '.ai', '.nativ', '.gitignore'];
const projectEntries = (repo) => fs.readdirSync(repo).filter((name) => name !== '.git');

const readExclude = (repo) => {
  const file = path.join(repo, '.git', 'info', 'exclude');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
};
const excludeLines = (repo) =>
  readExclude(repo).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

const project = makeExternalProject();
try {
  const paths = ['/AGENTS.md', '/.codex/'];
  const file = path.join(project.repo, '.git', 'info', 'exclude');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, '# mine\n*.log\n');

  // Idempotent: a second run adds no duplicate lines and changes nothing.
  assert.equal(writeExcludeBlock(project.repo, paths), true);
  const first = readExclude(project.repo);
  assert.equal(writeExcludeBlock(project.repo, paths), false, 'second run is a no-op');
  assert.equal(readExclude(project.repo), first);
  const lines = excludeLines(project.repo);
  assert.equal(lines.filter((l) => l === '/AGENTS.md').length, 1);
  assert.equal(lines.filter((l) => l === BLOCK_START).length, 1);

  // A linked worktree writes to the common git dir, not its own .git file.
  const linked = path.join(project.tmp, 'linked');
  git(project.repo, 'worktree', 'add', '-q', linked, '-b', 'side');
  assert.equal(fs.realpathSync(excludeFilePath(linked)), fs.realpathSync(file));
  assert.equal(writeExcludeBlock(linked, paths), false, 'worktree sees the same block');
  assert.equal(writeExcludeBlock(linked, [...paths, '/GEMINI.md']), true);
  assert.ok(excludeLines(project.repo).includes('/GEMINI.md'), 'written via common dir');

  // Removal touches only the nativ block.
  assert.equal(removeExcludeBlock(project.repo), true);
  const after = excludeLines(project.repo);
  assert.ok(after.includes('# mine') && after.includes('*.log'), 'user lines kept');
  assert.equal(after.some((l) => l === BLOCK_START || l.startsWith('/')), false);
  assert.equal(removeExcludeBlock(project.repo), false, 'second removal is a no-op');
} finally {
  project.cleanup();
}

const home = process.env.NATIV_HOME;
const setupProject = makeExternalProject();
const extras = [];
process.env.NATIV_HOME = setupProject.home;
try {
  // Claude only: zero project files, clean status, nothing excluded.
  applySetup(setupProject.repo, opts);
  assert.deepEqual(projectEntries(setupProject.repo), [], 'Claude writes zero project files');
  assert.equal(git(setupProject.repo, 'status', '--porcelain').trim(), '');
  assert.equal(excludeLines(setupProject.repo).some((l) => /AGENTS|GEMINI|\.codex/.test(l)), false);

  // Each other CLI writes only its own files, all excluded, status clean.
  for (const [cli, files] of Object.entries(providerFiles)) {
    const one = makeExternalProject();
    extras.push(one);
    process.env.NATIV_HOME = one.home;
    applySetup(one.repo, { ...opts, clis: [cli] });
    for (const rel of files) {
      assert.ok(fs.existsSync(path.join(one.repo, rel)), `${cli}: ${rel} written`);
    }
    for (const rel of claudeFiles) {
      assert.equal(fs.existsSync(path.join(one.repo, rel)), false, `${cli}: no ${rel}`);
    }
    const lines = excludeLines(one.repo);
    for (const rel of files) {
      assert.ok(lines.some((l) => l.replace(/^\//, '') === rel || rel.startsWith(l.replace(/^\/|\/$/g, '') + '/')),
        `${cli}: ${rel} listed in .git/info/exclude`);
    }
    assert.equal(git(one.repo, 'status', '--porcelain').trim(), '', `${cli}: git status clean`);
  }

  // Shared visibility: the team commits the files, so no exclude is written.
  const shared = makeExternalProject();
  extras.push(shared);
  process.env.NATIV_HOME = shared.home;
  const before = readExclude(shared.repo);
  applySetup(shared.repo, { ...opts, clis: ['codex'], gitVisibility: 'shared' });
  assert.equal(readExclude(shared.repo), before, 'shared writes no exclude');
  assert.ok(fs.existsSync(path.join(shared.repo, 'AGENTS.md')));
} finally {
  if (home === undefined) delete process.env.NATIV_HOME;
  else process.env.NATIV_HOME = home;
  for (const extra of extras) extra.cleanup();
  setupProject.cleanup();
}

console.log('init footprint: ok');
