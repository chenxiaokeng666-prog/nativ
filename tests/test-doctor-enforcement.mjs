import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectChecks } from '../dist/tools/doctor.js';

console.log('--- Starting Doctor Enforcement Tests ---');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doctor-enf-home-'));

function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-doctor-enf-'));
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config), 'utf8');
  return dir;
}

async function enforcementCheck(config) {
  const root = project(config);
  const safety = { home, env: {}, listIgnored: () => [] };
  const checks = await collectChecks(root, { safety, hasBinary: () => false });
  return checks.find((c) => c.id ==='enforcement');
}

// warn outside prototype is a warning
{
  const check = await enforcementCheck({ enforcement: 'warn', profile: 'solo' });
  assert.equal(check.status, 'warn');
  assert.match(check.message, /prototype/);
  const bare = await enforcementCheck({ enforcement: 'warn' });
  assert.equal(bare.status, 'warn', 'no profile counts as not prototype');
  console.log('✔ warn outside prototype warns');
}

// warn in prototype is expected
{
  const check = await enforcementCheck({ enforcement: 'warn', profile: 'prototype' });
  assert.equal(check.status, 'ok');
  console.log('✔ warn in prototype is ok');
}

// block is ok everywhere
{
  const check = await enforcementCheck({ enforcement: 'block', profile: 'enterprise' });
  assert.equal(check.status, 'ok');
  console.log('✔ block is ok');
}

// a stored off still warns, in any profile
{
  const check = await enforcementCheck({ enforcement: 'off', profile: 'prototype' });
  assert.equal(check.status, 'warn');
  assert.match(check.message, /off/);
  console.log('✔ stored off warns');
}

console.log('--- Doctor Enforcement Tests Passed ---');
