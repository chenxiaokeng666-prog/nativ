import assert from 'node:assert/strict';
import path from 'node:path';
import { resolveStateHome } from '../src/modules/state/index.ts';

const abs = path.resolve('/x/nativ-home');
assert.equal(resolveStateHome({ env: { NATIV_HOME: abs } }), abs);
assert.throws(() => resolveStateHome({ env: { NATIV_HOME: 'rel' } }), /NATIV_HOME/);

const local = path.resolve('/x/local');
assert.equal(
  resolveStateHome({ env: { LOCALAPPDATA: local }, platform: 'win32', homedir: '/h' }),
  path.join(local, 'nativ'),
);
assert.throws(() => resolveStateHome({ env: {}, platform: 'win32' }), /LOCALAPPDATA/);

const home = path.resolve('/h');
assert.equal(
  resolveStateHome({ env: {}, platform: 'darwin', homedir: home }),
  path.join(home, 'Library', 'Application Support', 'nativ'),
);
assert.equal(
  resolveStateHome({ env: {}, platform: 'linux', homedir: home }),
  path.join(home, '.local', 'share', 'nativ'),
);
const xdg = path.resolve('/xdg');
assert.equal(
  resolveStateHome({ env: { XDG_DATA_HOME: xdg }, platform: 'linux', homedir: home }),
  path.join(xdg, 'nativ'),
);
console.log('state-home ok');
