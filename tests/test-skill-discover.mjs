import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

console.log('--- Starting Skill Discovery Tests ---');

const { discoverSkills, parseFrontmatter, installedPluginSkillDirs } = await import('../dist/core/skills/discover.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-skills-'));

function skill(base, folder, text) {
  const dir = path.join(base, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), text);
}

try {
  const project = path.join(tmp, 'project');
  const home = path.join(tmp, 'home');
  const plugin = path.join(tmp, 'plugin-skills');
  skill(path.join(project, '.claude', 'skills'), 'a', '---\nname: alpha\ndescription: "Does A"\n---\nBODY-A\n');
  skill(path.join(home, '.claude', 'skills'), 'b', '---\nname: beta\ndescription: Does B\n---\nBODY-B\n');
  skill(plugin, 'c', '---\r\nname: gamma\r\ndescription: Does C\r\n---\r\n');
  skill(plugin, 'nofront', 'no frontmatter here');

  const found = discoverSkills({ projectRoot: project, homeDir: home, pluginSkillDirs: [plugin] });
  const bySource = Object.fromEntries(found.map((s) => [s.source, s]));
  assert.equal(found.length, 3);
  assert.equal(bySource.project.name, 'alpha');
  assert.equal(bySource.project.description, 'Does A');
  assert.equal(bySource.user.name, 'beta');
  assert.equal(bySource.plugin.name, 'gamma');
  assert.equal(bySource.plugin.description, 'Does C');
  assert.ok(found.every((s) => !JSON.stringify(s).includes('BODY')));

  const long = parseFrontmatter(`---\nname: x\ndescription: ${'d'.repeat(500)}\n---\n`);
  assert.equal(long.description.length, 200);
  assert.equal(parseFrontmatter('---\ndescription: only\n---\n'), null);

  const huge = '---\nname: big\ndescription: ok\n---\n' + 'z'.repeat(200000);
  skill(path.join(project, '.claude', 'skills'), 'big', huge);
  const again = discoverSkills({ projectRoot: project });
  assert.equal(again.find((s) => s.name === 'big').description, 'ok');

  assert.deepEqual(discoverSkills({ projectRoot: path.join(tmp, 'missing') }), []);

  // paths as string and as list
  assert.deepEqual(parseFrontmatter('---\nname: p\npaths: "a/**", b\n---\n').paths, ['a/**', 'b']);
  assert.deepEqual(parseFrontmatter('---\nname: p\npaths: [a, "b"]\n---\n').paths, ['a', 'b']);
  assert.deepEqual(parseFrontmatter('---\nname: p\npaths:\n  - a\n  - \'b\'\n---\n').paths, ['a', 'b']);
  assert.equal(parseFrontmatter('---\nname: p\npaths:\n---\n').paths, undefined);

  // brace globs stay whole
  assert.deepEqual(parseFrontmatter('---\nname: p\npaths: src/{a,b}/**, c\n---\n').paths, ['src/{a,b}/**', 'c']);

  // version number beats mtime: 10.0.0 is newer than 9.0.0
  const vcache = path.join(tmp, 'vcache', 'cache', 'm', 'p');
  skill(path.join(vcache, '9.0.0', 'skills'), 's', '---\nname: s9\n---\n');
  skill(path.join(vcache, '10.0.0', 'skills'), 's', '---\nname: s10\n---\n');
  fs.utimesSync(path.join(vcache, '10.0.0'), new Date(1000), new Date(1000));
  assert.deepEqual(installedPluginSkillDirs(path.join(tmp, 'vcache')), [path.join(vcache, '10.0.0', 'skills')]);

  // parsed folder beats unparsed one even when the unparsed one is newer
  const mixed = path.join(tmp, 'mixed', 'cache', 'm', 'p');
  skill(path.join(mixed, '1.0.0', 'skills'), 's', '---\nname: m1\n---\n');
  skill(path.join(mixed, 'latest', 'skills'), 's', '---\nname: ml\n---\n');
  fs.utimesSync(path.join(mixed, '1.0.0'), new Date(1000), new Date(1000));
  assert.deepEqual(installedPluginSkillDirs(path.join(tmp, 'mixed')), [path.join(mixed, '1.0.0', 'skills')]);

  // no folder parses: mtime decides
  const unparsed = path.join(tmp, 'unparsed', 'cache', 'm', 'p');
  skill(path.join(unparsed, 'alpha', 'skills'), 's', '---\nname: ua\n---\n');
  skill(path.join(unparsed, 'beta', 'skills'), 's', '---\nname: ub\n---\n');
  fs.utimesSync(path.join(unparsed, 'alpha'), new Date(1000), new Date(1000));
  assert.deepEqual(installedPluginSkillDirs(path.join(tmp, 'unparsed')), [path.join(unparsed, 'beta', 'skills')]);

  // a release beats its own prerelease, whatever the mtimes
  const pre = path.join(tmp, 'pre', 'cache', 'm', 'p');
  skill(path.join(pre, '2.0.0', 'skills'), 's', '---\nname: r\n---\n');
  skill(path.join(pre, '2.0.0-beta', 'skills'), 's', '---\nname: b\n---\n');
  fs.utimesSync(path.join(pre, '2.0.0'), new Date(1000), new Date(1000));
  assert.deepEqual(installedPluginSkillDirs(path.join(tmp, 'pre')), [path.join(pre, '2.0.0', 'skills')]);

  // installed plugins: newest version wins, override respected
  const pcache = path.join(home, '.claude', 'plugins', 'cache', 'mk', 'pl');
  skill(path.join(pcache, '1.0.0', 'skills'), 'old', '---\nname: old\n---\n');
  skill(path.join(pcache, '2.0.0', 'skills'), 'new', '---\nname: new\n---\n');
  fs.utimesSync(path.join(pcache, '1.0.0'), new Date(1000), new Date(1000));
  assert.deepEqual(installedPluginSkillDirs(path.join(home, '.claude', 'plugins')), [path.join(pcache, '2.0.0', 'skills')]);
  const override = path.join(tmp, 'ocache');
  skill(path.join(override, 'cache', 'm', 'p', '1', 'skills'), 'z', '---\nname: z\n---\n');
  assert.deepEqual(installedPluginSkillDirs(override), [path.join(override, 'cache', 'm', 'p', '1', 'skills')]);
  assert.deepEqual(installedPluginSkillDirs(path.join(tmp, 'nohome', 'plugins')), []);

  // installPath from installed_plugins.json beats the newest cache folder
  const ip = path.join(tmp, 'ip');
  skill(path.join(ip, 'cache', 'm', 'p', '1.0.0', 'skills'), 's', '---\nname: i1\n---\n');
  skill(path.join(ip, 'cache', 'm', 'p', '2.0.0', 'skills'), 's', '---\nname: i2\n---\n');
  const pinned = path.join(ip, 'cache', 'm', 'p', '1.0.0');
  const rec = { scope: 'user', installPath: pinned, version: '1.0.0' };
  const other = { scope: 'project', installPath: path.join(tmp, 'nowhere'), projectPath: path.join(tmp, 'other') };
  fs.writeFileSync(path.join(ip, 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { 'p@m': [rec], 'q@m': [other] } }));
  assert.deepEqual(installedPluginSkillDirs(ip), [path.join(pinned, 'skills')]);

  // a plugin recorded for another project is not re-added from the cache
  const fb = path.join(tmp, 'fb');
  const foreign = path.join(fb, 'cache', 'm', 'q', '1.0.0');
  skill(path.join(foreign, 'skills'), 's', '---\nname: fq\n---\n');
  const fbRec = { scope: 'project', installPath: foreign, projectPath: path.join(tmp, 'other') };
  const fbJson = JSON.stringify({ version: 2, plugins: { 'q@m': [fbRec] } });
  fs.writeFileSync(path.join(fb, 'installed_plugins.json'), fbJson);
  assert.deepEqual(installedPluginSkillDirs(fb, path.join(tmp, 'mine')), []);
  assert.deepEqual(installedPluginSkillDirs(fb, path.join(tmp, 'other')), [path.join(foreign, 'skills')]);

  // unreadable SKILL.md is skipped, sibling still found
  const bad = path.join(tmp, 'bad');
  fs.mkdirSync(path.join(bad, 'x', 'SKILL.md'), { recursive: true });
  skill(bad, 'good', '---\nname: good\n---\n');
  assert.deepEqual(discoverSkills({ pluginSkillDirs: [bad] }).map((s) => s.name), ['good']);

  console.log('PASS: skill discovery');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
