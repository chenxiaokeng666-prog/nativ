import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { renderPlugin, findStaleFiles, PLUGIN_NAME, PLUGIN_DIR, PLUGIN_RELEASE_BRANCH } from '../scripts/sync-plugin.mjs';
import { buildDesiredConfig, resolveCliInvocation } from '../dist/core/setup-assets.js';
import { renderRoleSlice } from '../dist/core/setup/directive.js';
import { PRE_TOOL_USE_MATCHER } from '../dist/core/setup/types.js';

console.log('--- Starting Plugin Manifest Tests ---');

const root = path.resolve('.');
// LF whatever the checkout uses: a Windows clone with core.autocrlf has CRLF on disk, which is not a difference.
const read = (rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
const readJson = (rel) => JSON.parse(read(rel));
const exists = (rel) => fs.existsSync(path.join(root, ...rel.split('/')));
const SYNC = path.join(root, 'scripts', 'sync-plugin.mjs');
const runSync = (...args) => spawnSync(process.execPath, [SYNC, ...args], { encoding: 'utf8', cwd: root, timeout: 60_000 });

const pkg = readJson('package.json');
const rendered = await renderPlugin(root);
const frontmatter = (text) => Object.fromEntries((/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '').split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));

// Test 1: the committed plugin is exactly what the generator renders, with nothing stale
{
  for (const [rel, content] of rendered) {
    assert.ok(exists(rel), `${rel} must be committed: run \`npm run sync-plugin\``);
    assert.equal(read(rel), content, `${rel} is out of sync with its source: run \`npm run sync-plugin\``);
  }
  assert.deepEqual(findStaleFiles(root, new Set(rendered.keys())), [], 'no file under plugin/ that the generator does not produce');
  const check = runSync('--check');
  assert.equal(check.status, 0, `--check must pass on a synced tree: ${check.stderr}`);
  console.log(`✔ Test 1: all ${rendered.size} plugin files match what the generator renders`);
}

// Test 2: the generator writes to a chosen root, and --check catches drift and stale files
{
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-plugin-out-'));
  const first = runSync('--out', out);
  assert.equal(first.status, 0, first.stderr);
  for (const [rel, content] of rendered) assert.equal(fs.readFileSync(path.join(out, ...rel.split('/')), 'utf8'), content, `${rel} rendered into the temp root`);
  assert.match(runSync('--out', out).stdout, /already in sync/, 'a second run changes nothing');
  assert.equal(runSync('--out', out, '--check').status, 0);

  fs.appendFileSync(path.join(out, PLUGIN_DIR, 'hooks', 'hooks.json'), ' ');
  const drift = runSync('--out', out, '--check');
  assert.equal(drift.status, 1, 'drift fails --check');
  assert.match(drift.stderr, /hooks\/hooks\.json/);

  fs.writeFileSync(path.join(out, PLUGIN_DIR, 'agents', 'leftover.md'), 'stale', 'utf8');
  assert.equal(runSync('--out', out, '--check').status, 1, 'a stale file fails --check');
  assert.equal(runSync('--out', out).status, 0);
  assert.ok(!fs.existsSync(path.join(out, PLUGIN_DIR, 'agents', 'leftover.md')), 'a normal run removes the stale file');
  assert.equal(runSync('--out', out, '--check').status, 0, 'and the tree is in sync again');
  fs.rmSync(out, { recursive: true, force: true });
  console.log('✔ Test 2: --out relocates output; --check catches drift and stale files; a run repairs both');
}

// Test 3: plugin.json follows package.json and the documented manifest shape
{
  const manifest = readJson(`${PLUGIN_DIR}/.claude-plugin/plugin.json`);
  assert.equal(manifest.name, PLUGIN_NAME);
  assert.match(manifest.name, /^[a-z0-9-]+$/, 'kebab-case');
  assert.equal(manifest.version, pkg.version, 'the plugin version follows package.json');
  assert.ok(manifest.description.length > 20 && manifest.author?.name && manifest.license);
  // The repository is public: the plugin links to the same GitHub URL as package.json.
  const repoUrl = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
  assert.equal(pkg.repository.url, 'git+https://github.com/njeybe/nativ.git', 'package.json links the public repository for npm provenance');
  assert.match(manifest.homepage, /^https:\/\//, 'homepage must parse as a URL or the plugin fails to load');
  assert.equal(manifest.homepage, repoUrl, 'plugin homepage matches the package repository');
  assert.equal(manifest.repository, repoUrl, 'plugin repository matches the package repository');
  assert.deepEqual(Object.keys(manifest).filter((k) => ['hooks', 'mcpServers', 'agents', 'skills', 'commands'].includes(k)), [], 'components use their default locations, not manifest keys');
  console.log('✔ Test 3: plugin.json is valid, kebab-case, and versioned from package.json');
}

// Test 4: hooks and MCP come from the same source as `nativ setup`
{
  const desired = buildDesiredConfig(resolveCliInvocation({ command: 'nativ' }));
  const hooks = readJson(`${PLUGIN_DIR}/hooks/hooks.json`);
  assert.deepEqual(Object.keys(hooks), ['hooks'], 'a plugin hooks file wraps the events in a top-level hooks key');
  const bin = '${CLAUDE_PLUGIN_ROOT}/bin/nativ.mjs';
  const pre = hooks.hooks.PreToolUse;
  assert.equal(pre[0].matcher, PRE_TOOL_USE_MATCHER, 'the matcher still equals PRE_TOOL_USE_MATCHER');
  assert.equal(pre[0].matcher, desired.preToolUse.matcher);
  assert.deepEqual(pre[0].hooks, [
    { type: 'command', command: `node "${bin}" hook check --cli claude`, timeout: 10, onFailure: 'block' },
  ]);
  assert.equal(hooks.hooks.SessionStart[0].matcher, desired.sessionStart.matcher);
  assert.equal(hooks.hooks.SessionStart[0].hooks[0].command, `node "${bin}" hook context --cli claude --from-plugin`);
  const commands = Object.values(hooks.hooks).flat().flatMap((g) => g.hooks.map((h) => h.command));
  assert.ok(commands.length >= 7, 'every hook is checked');
  for (const command of commands) {
    assert.ok(command.startsWith(`node "${bin}" hook `), `hook uses the bundled CLI: ${command}`);
    assert.ok(!/(^|[\s"/\\])nativ(\s|$)/.test(command), `no bare nativ binary: ${command}`);
  }

  const mcp = readJson(`${PLUGIN_DIR}/.mcp.json`);
  assert.deepEqual(mcp, { mcpServers: { nativ: { command: 'node', args: [bin, 'mcp'] } } });
  assert.notEqual(mcp.mcpServers.nativ.command, 'nativ', 'the MCP server is not a bare nativ binary');
  console.log('✔ Test 4: hooks.json and .mcp.json match the setup generator');
}

// Test 5: agents follow the templates, with the plugin's MCP tool prefix
{
  for (const file of ['architect.md', 'worker.md', 'verifier.md', 'explorer.md']) {
    const agent = read(`${PLUGIN_DIR}/agents/${file}`);
    const template = read(`templates/claude-agents/${file}`);
    const fm = frontmatter(agent);
    assert.equal(fm.name, file.replace('.md', ''), `${file} name`);
    assert.ok(fm.description.length > 30, `${file} has a description that tells Claude when to delegate`);
    if (/\bmcp__nativ(?=__|\b)/.test(template)) {
      assert.match(fm.tools, /mcp__plugin_nativ_nativ(?=__|\b)/, `${file} uses the plugin's MCP tool prefix (mcp__plugin_<plugin>_<server>)`);
    }
    assert.ok(!/\bmcp__nativ(?=__|\b)/.test(fm.tools), `${file} must not use the project-scope prefix, which matches nothing inside a plugin`);
    const slice = renderRoleSlice(file.replace('.md', ''));
    const expected = `${template.trimEnd()}\n\n## Directive\n\n${slice}\n`;
    assert.equal(agent, expected.replace(/\bmcp__nativ(?=__|\b)/g, 'mcp__plugin_nativ_nativ'), `${file} is its template plus the directive slice, tool prefix aside`);
  }
  for (const agent of ['verifier', 'explorer']) {
    const tools = frontmatter(read(`${PLUGIN_DIR}/agents/${agent}.md`)).tools;
    assert.ok(!/\b(Edit|Write|MultiEdit|NotebookEdit)\b/.test(tools), `the ${agent} stays read-only`);
  }
  assert.equal(frontmatter(read(`${PLUGIN_DIR}/agents/explorer.md`)).tools, 'Read, Grep, Glob', 'the explorer cannot run commands or nativ tools');
  const verifierText = read(`${PLUGIN_DIR}/agents/verifier.md`);
  for (const part of ['Contract and scope', 'Code style']) {
    assert.ok(verifierText.includes(part), `the verifier reports the "${part}" part separately`);
  }
  console.log('✔ Test 5: plugin agents mirror the templates and use the plugin MCP prefix');
}

// Test 6: the skill carries the directive and says what a plugin cannot do
{
  const skill = read(`${PLUGIN_DIR}/skills/nativ/SKILL.md`);
  const fm = frontmatter(skill);
  assert.equal(fm.name, 'nativ');
  assert.ok(fm.description.length > 40, 'a skill description drives when Claude loads it');
  for (const marker of ['## Roles', '## Task loop', '## When the contract is wrong', '## Air-gap (critical)', '## Code style']) assert.ok(skill.includes(marker), `skill includes ${marker} from AGENTS.md`);
  assert.match(skill, /`recommendedModel`.*`model` parameter/, 'skill tells the manager to pass the recommended model');
  assert.match(skill, /`specSlices`, read those first/, 'skill tells workers to read spec slices first');
  assert.match(read(`${PLUGIN_DIR}/agents/worker.md`), /`specSlices`, read those first/, 'worker reads spec slices first');
  assert.match(skill, /npm i -g @njeybe\/nativ/, 'says the plugin needs nativ installed');
  assert.match(skill, /A plugin cannot ship permission rules\. Run `nativ setup`/, 'says permissions come from nativ setup');
  assert.equal(skill.split('# nativ Agent Directive').length, 1, 'the directive title is not duplicated');
  assert.ok(!exists(`${PLUGIN_DIR}/settings.json`), 'a plugin cannot carry permission rules, so none are pretended');
  console.log('✔ Test 6: the skill carries the AGENTS.md rules and the plugin limits');
}

// Test 7: the marketplace entry points at the plugin, and names agree
{
  const marketplace = readJson('.claude-plugin/marketplace.json');
  assert.equal(marketplace.name, PLUGIN_NAME);
  assert.ok(marketplace.owner?.name, 'owner is required');
  assert.equal(marketplace.plugins.length, 1);
  const entry = marketplace.plugins[0];
  // The default branch has no bin/ (it is git-ignored), so a relative source would install hooks that cannot start.
  // The URL is full HTTPS: Claude Code clones an owner/repo shorthand over SSH, which fails for users without keys.
  const httpsUrl = 'https://github.com/njeybe/nativ.git';
  assert.deepEqual(entry.source, { source: 'git-subdir', url: httpsUrl, path: PLUGIN_DIR, ref: PLUGIN_RELEASE_BRANCH },
    'the plugin folder of the release branch, where the built bundle lives');
  assert.ok(exists(`${PLUGIN_DIR}/.claude-plugin/plugin.json`), 'the source directory holds the manifest');
  assert.equal(entry.name, readJson(`${PLUGIN_DIR}/.claude-plugin/plugin.json`).name, 'entry name equals manifest name, or installs by manifest name fail');
  assert.equal(entry.version, pkg.version);
  assert.ok(!entry.source.path.includes('..'));
  assert.match(read('.github/workflows/release.yml'), new RegExp(`git push origin ${entry.source.ref}\\b`),
    'the release job pushes the built plugin to the branch the marketplace reads');
  console.log('✔ Test 7: the marketplace installs the built plugin from the release branch and the names agree');
}

// Test 8: packaging
{
  assert.equal(pkg.scripts['sync-plugin'], 'node scripts/sync-plugin.mjs');
  assert.ok(pkg.files.includes('plugin'), 'the plugin ships in the npm package');
  assert.ok(!/antigravity/i.test(pkg.description), 'the package description is no longer vendor-specific');
  console.log('✔ Test 8: package.json exposes sync-plugin and ships the plugin');
}

// Test 9: Claude Code's own validator accepts both, strictly (skipped when Claude Code is not installed)
{
  const probe = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { stdio: 'ignore' });
  if (probe.status !== 0) {
    console.log('- Test 9: skipped (claude is not on PATH)');
  } else {
    const validate = (target) => spawnSync('claude', ['plugin', 'validate', target, '--strict'], { encoding: 'utf8', cwd: root, timeout: 120_000, shell: process.platform === 'win32' });
    for (const target of ['./plugin', '.']) {
      const result = validate(target);
      assert.equal(result.status, 0, `claude plugin validate ${target} --strict failed:\n${result.stdout}${result.stderr}`);
      assert.match(result.stdout, /Validation passed/);
    }
    console.log('✔ Test 9: `claude plugin validate --strict` accepts the plugin and the marketplace');
  }
}

// Test 10: one version everywhere, and the publishing metadata is complete
{
  const pkg = readJson('package.json');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/, 'package.json has a plain semver version');
  const cli = spawnSync(process.execPath, [path.join(root, 'bin', 'cli.js'), '--version'], { encoding: 'utf8' });
  assert.equal(cli.stdout.trim(), pkg.version, '`nativ --version` reports the package.json version');
  assert.equal(readJson('plugin/.claude-plugin/plugin.json').version, pkg.version, 'plugin.json version');
  assert.equal(readJson('.claude-plugin/marketplace.json').plugins[0].version, pkg.version, 'marketplace version');
  assert.ok(pkg.author && typeof pkg.author === 'string', 'package.json names an author');
  assert.equal(pkg.license, 'MIT');
  assert.match(pkg.engines?.node ?? '', /^>=\d+/, 'package.json declares the supported Node version');
  assert.match(pkg.scripts.prepublishOnly, /build/, 'publishing rebuilds first');
  assert.match(pkg.scripts.prepublishOnly, /sync-plugin\.mjs --check/, 'publishing fails if the plugin is out of sync');
  const license = read('LICENSE');
  assert.match(license, /^MIT License/);
  assert.ok(license.includes(pkg.author), 'the LICENSE names the package author');
  assert.match(read('CHANGELOG.md'), new RegExp(`^## ${pkg.version.replace(/\./g, '\\.')}\\b`, 'm'), 'the changelog has an entry for this version');
  console.log('✔ Test 10: one version across CLI, plugin and marketplace; license, author, engines and changelog are in place');

  // What npm would actually publish
  const pack = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { encoding: 'utf8', shell: process.platform === 'win32' });
  assert.equal(pack.status, 0, `npm pack --dry-run failed: ${pack.stderr}`);
  const packed = JSON.parse(pack.stdout)[0].files.map((f) => f.path);
  for (const required of ['LICENSE', 'CHANGELOG.md', 'README.md', 'package.json', 'bin/cli.js', 'plugin/.claude-plugin/plugin.json', 'templates/AGENTS.md', 'templates/claude-agents/worker.md', 'dist/index.js']) {
    assert.ok(packed.includes(required), `the published package includes ${required}`);
  }
  assert.ok(!packed.some((f) => /^(tests|\.ai|\.nativ|\.claude|\.worktrees)\//.test(f) || f === '.env'), 'no tests, project state or secrets are published');
  console.log('✔ Test 11: the npm package contains the license, changelog, plugin and templates, and no project state');

  // The package is published under the author's scope; the unscoped name belongs to someone else.
  assert.equal(pkg.name, '@njeybe/nativ', 'package name');
  assert.equal(pkg.publishConfig?.access, 'public', 'a scoped package is restricted unless publishConfig.access is public');
  assert.deepEqual(Object.keys(pkg.bin), ['nativ'], 'the command stays nativ whatever the package is called');
  assert.equal(readJson('package-lock.json').name, pkg.name, 'the lockfile names the same package');
  for (const rel of ['README.md', 'docs/installation.md', 'templates/GEMINI.md', 'plugin/skills/nativ/SKILL.md']) {
    assert.ok(read(rel).includes('@njeybe/nativ') || rel === 'templates/GEMINI.md' || rel === 'plugin/skills/nativ/SKILL.md', `${rel} names the package`);
    assert.ok(!/\bnativ-cli\b/.test(read(rel)), `${rel} must not point users at the old nativ-cli package`);
  }
  assert.ok(read('CHANGELOG.md').includes('@njeybe/nativ'), 'the changelog explains the rename');
  console.log('✔ Test 12: published as @njeybe/nativ (public), command still nativ, no stale nativ-cli in user-facing files');

  // The repository is public and npm provenance needs the link; installs still go through npm.
  assert.equal(pkg.repository.url, 'git+https://github.com/njeybe/nativ.git', 'package.json declares the GitHub repository');
  assert.equal(readJson('package-lock.json').version, pkg.version, 'the lockfile carries the package version');
  assert.equal(readJson('package-lock.json').packages[''].version, pkg.version, 'and so does its root package entry');
  for (const rel of ['README.md', 'docs/installation.md', 'templates/GEMINI.md', 'templates/AGENTS.md', 'plugin/skills/nativ/SKILL.md']) {
    const text = read(rel);
    assert.ok(!/github:njeybe|npm i(nstall)? [^\n]*github\.com\/njeybe|marketplace add/i.test(text), `${rel} must not tell users to install from GitHub instead of npm`);
  }
  const owner = readJson('.claude-plugin/marketplace.json').owner.name;
  assert.equal(owner, pkg.author, 'the marketplace owner is the package author');
  console.log('✔ Test 13: the public repository is linked and no install path uses GitHub instead of npm');
}

console.log('\n🎉 ALL PLUGIN MANIFEST TESTS PASSED!');
