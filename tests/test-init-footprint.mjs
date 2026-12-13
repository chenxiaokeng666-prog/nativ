// Setup footprint per CLI in an external-state project, and .git/info/exclude.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

// Map .js specifiers to the .ts sources so no build is needed.
const hook = 'export async function resolve(s,c,n){try{return await n(s,c)}catch(e){if(s.endsWith(".js"))return n(s.slice(0,-3)+".ts",c);throw e}}';
register('data:text/javascript,'+encodeURIComponent(hook));
const { git, makeExternalProject } = await import('./helpers/external-project.mjs');
const { applySetup } = await import('../src/core/setup/setup-planner.ts');

const opts = { command: 'nativ', hasBinary: () => true };
const providerFiles = {
  codex: ['AGENTS.md', '.codex/hooks.json'],
  gemini: ['AGENTS.md', 'GEMINI.md', '.gemini/settings.json'],
  antigravity: ['AGENTS.md', 'GEMINI.md', '.agents/hooks.json'],
};
const claudeFiles = ['.mcp.json', '.claude', 'CLAUDE.md', '.ai', '.nativ', '.gitignore'];

const projectEntries = (repo) =>
  fs.readdirSync(repo).filter((name) => name !== '.git');

const readExclude = (repo) => {
  const file = path.join(repo, '.git', 'info', 'exclude');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
};

const excludeLines = (repo) =>
  readExclude(repo).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

const home = process.env.NATIV_HOME;
const project = makeExternalProject();
process.env.NATIV_HOME = project.home;
try {
  // Claude only: zero project files, clean status, nothing excluded.
  applySetup(project.repo, opts);
  assert.deepEqual(projectEntries(project.repo), [], 'Claude writes zero project files');
  assert.equal(git(project.repo, 'status', '--porcelain').trim(), '');
  assert.equal(excludeLines(project.repo).some((l) => /AGENTS|GEMINI|\.codex/.test(l)), false);

  // Each other CLI writes only its own files, all excluded, status clean.
  for (const [cli, files] of Object.entries(providerFiles)) {
    const one = makeExternalProject();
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
    one.cleanup();
  }

  // Shared visibility: the team commits the files, so no exclude is written.
  const shared = makeExternalProject();
  process.env.NATIV_HOME = shared.home;
  const before = readExclude(shared.repo);
  applySetup(shared.repo, { ...opts, clis: ['codex'], gitVisibility: 'shared' });
  assert.equal(readExclude(shared.repo), before, 'shared writes no exclude');
  assert.ok(fs.existsSync(path.join(shared.repo, 'AGENTS.md')));
  shared.cleanup();
} finally {
  if (home === undefined) delete process.env.NATIV_HOME;
  else process.env.NATIV_HOME = home;
  project.cleanup();
}

console.log('init footprint: ok');
