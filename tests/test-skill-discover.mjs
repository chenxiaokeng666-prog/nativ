import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

console.log('--- Starting Skill Discovery Tests ---');

const { discoverSkills, parseFrontmatter } = await import('../dist/core/skills/discover.js');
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
  console.log('PASS: skill discovery');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
