import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { settingsWrite, setProfile, loadProfile } from '../src/modules/settings/index.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-write-'));
fs.mkdirSync(path.join(root, '.ai'));
const file = path.join(fs.realpathSync(root), '.nativ', 'config.json');
assert.equal(path.resolve(settingsWrite.projectConfigPath(root)), path.resolve(file));

settingsWrite.mutateProjectConfig(root, (c) => { c.custom = 1; });
settingsWrite.mutateProjectConfig(root, (c) => { c.other = 'x'; });
assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { custom: 1, other: 'x' });

setProfile(root, 'solo');
assert.equal(loadProfile(root), 'solo');
assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).custom, 1);

// A leading byte-order mark must not hide the config
fs.writeFileSync(file, '\uFEFF' + JSON.stringify({ bom: true }));
assert.deepEqual(settingsWrite.readProjectConfig(root), { bom: true });

fs.rmSync(root, { recursive: true, force: true });
console.log('settings-write: ok');
