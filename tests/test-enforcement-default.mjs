import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEnforcementMode, readStoredEnforcement } from '../dist/core/enforcement.js';

console.log('--- Starting Enforcement Default Tests ---');

function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-enf-default-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  if (config !== undefined) {
    fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config), 'utf8');
  }
  return dir;
}

// default is block
{
  const dir = project();
  assert.equal(loadEnforcementMode(dir), 'block', 'no config means block');
  const bare = project({});
  assert.equal(loadEnforcementMode(bare), 'block', 'no enforcement key means block');
  console.log('✔ default is block');
}

// explicit key wins
{
  assert.equal(loadEnforcementMode(project({ enforcement: 'warn' })), 'warn');
  assert.equal(loadEnforcementMode(project({ enforcement: 'block', profile: 'prototype' })), 'block');
  console.log('✔ explicit key wins');
}

// legacy off reads as warn
{
  assert.equal(loadEnforcementMode(project({ enforcement: 'off' })), 'warn');
  assert.equal(loadEnforcementMode(project({ profile: 'prototype' })), 'warn');
  console.log('✔ legacy off reads as warn');
}

// raw stored value readable
{
  assert.equal(readStoredEnforcement(project({ enforcement: 'off' })), 'off');
  assert.equal(readStoredEnforcement(project({ enforcement: 'block' })), 'block');
  assert.equal(readStoredEnforcement(project({})), undefined);
  assert.equal(readStoredEnforcement(project()), undefined);
  console.log('✔ raw stored value readable');
}

console.log('\n🎉 ALL ENFORCEMENT DEFAULT TESTS PASSED!');
