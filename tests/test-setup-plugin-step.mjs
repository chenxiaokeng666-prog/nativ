import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PLUGIN_INSTALL_STEP, planSetup } from '../dist/core/setup/setup-planner.js';

const made = [];
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const opts = { command: 'nativ', hasBinary: () => true };

function homeWith(settings) {
  const home = tmp('nativ-plugin-home-');
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify(settings));
  return home;
}

const warningsFor = (home) => planSetup(tmp('nativ-plugin-root-'), { ...opts, home }).warnings;

// The plugin enabled in the user's Claude settings: no install step.
const enabled = homeWith({ enabledPlugins: { 'nativ@nativ': true } });
assert.ok(!warningsFor(enabled).includes(PLUGIN_INSTALL_STEP), 'no install step with the plugin on');

// An empty home: the install step shows.
assert.ok(warningsFor(tmp('nativ-plugin-home-')).includes(PLUGIN_INSTALL_STEP), 'install step shows');

// A plugin switched off counts as missing.
const disabled = homeWith({ enabledPlugins: { 'nativ@nativ': false } });
assert.ok(warningsFor(disabled).includes(PLUGIN_INSTALL_STEP), 'install step shows for a disabled plugin');

for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
console.log('setup plugin step: ok');
