import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

console.log('--- Starting Claude Plugins Reader Tests ---');
const m = await import('../dist/core/claude-plugins.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cplugins-'));
const home = path.join(tmp, 'home');

// Plugins root precedence
assert.equal(m.resolvePluginsRoot({ CLAUDE_CODE_PLUGIN_CACHE_DIR: '/a' }, home), path.resolve('/a'));
assert.equal(m.resolvePluginsRoot({ CLAUDE_CONFIG_DIR: '/c' }, home), path.join(path.resolve('/c'), 'plugins'));
assert.equal(m.resolvePluginsRoot({}, home), path.join(home, '.claude', 'plugins'));

// Missing and malformed record files
const root = path.join(tmp, 'plugins');
assert.deepEqual(m.readInstalledPlugins(root), []);
fs.mkdirSync(root, { recursive: true });
fs.writeFileSync(path.join(root, 'installed_plugins.json'), '{not json');
assert.deepEqual(m.readInstalledPlugins(root), []);

// Several records per id, unknown fields, bad entries
const record = {
  version: 2,
  plugins: {
    'a@mk': [
      { scope: 'user', installPath: '/p/a1', version: '1.0.0', extra: 1 },
      { scope: 'project', installPath: '/p/a2', version: '2.0.0', projectPath: '/proj1' },
      { scope: 'project', installPath: '/p/a3', version: '3.0.0', projectPath: '/proj2' },
      { scope: 'user' },
      'junk',
    ],
    'b@mk': 'nope',
  },
};
fs.writeFileSync(path.join(root, 'installed_plugins.json'), JSON.stringify(record));
const all = m.readInstalledPlugins(root);
assert.equal(all.length, 3);
assert.equal(all[0].id, 'a@mk');
const forProj = m.installedPluginsFor(root, '/proj1');
assert.deepEqual(forProj.map((r) => r.installPath), ['/p/a1', '/p/a2']);
assert.deepEqual(m.installedPluginsFor(root).map((r) => r.installPath), ['/p/a1']);

// Project path case: ignored on win32 only
const has = (list) => list.some((r) => r.installPath === '/p/a2');
assert.equal(has(m.installedPluginsFor(root, '/PROJ1', 'win32')), true);
assert.equal(has(m.installedPluginsFor(root, '/PROJ1', 'linux')), false);

// Cache fallback: newest version, skip orphaned
const cache = path.join(root, 'cache');
for (const v of ['1.0.0', '1.10.0', '1.2.0']) fs.mkdirSync(path.join(cache, 'mk', 'p', v), { recursive: true });
fs.writeFileSync(path.join(cache, 'mk', 'p', '1.10.0', '.orphaned_at'), '1');
fs.mkdirSync(path.join(cache, 'mk', 'q', '0.1.0'), { recursive: true });
const dirs = m.cachedPluginDirs(root);
assert.deepEqual(
  dirs.map((d) => [d.marketplace, d.plugin, path.basename(d.dir)]),
  [['mk', 'p', '1.2.0'], ['mk', 'q', '0.1.0']],
);
assert.deepEqual(m.cachedPluginDirs(path.join(tmp, 'none')), []);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Claude plugins reader tests passed.');
