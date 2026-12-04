// Moving a role to another provider is refused when it is not connected.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { handleAttentionAct } from '../dist/server/routes/attention-routes.js';
import { listCards, raiseCard } from '../dist/core/attention.js';

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n${err.stack ?? err}`);
  }
}

const supervisor = { resume: async () => ({}) };
// No CLI binary, no env keys: every provider reads as not installed or signed out.
const offline = { hasBinary: () => false, env: {}, exists: () => false, keySource: () => null, readOnly: true };

function project() {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-move-'));
  fs.mkdirSync(path.join(cwd, '.ai'));
  const card = raiseCard(cwd, {
    kind: 'provider_auth', provider: 'claude-cli', message: 'm', actions: [], roles: ['worker'], taskIds: ['t1'],
  });
  return { cwd, card };
}

console.log('attention move_provider checks');

await test('refuses a provider that is not connected with LOCKED_MODEL', async () => {
  const { cwd, card } = project();
  try {
    const body = { cardId: card.id, action: 'move_provider', provider: 'codex-cli' };
    await assert.rejects(
      handleAttentionAct(cwd, body, supervisor, offline),
      (err) => err.code === 'LOCKED_MODEL' && err.status === 400,
    );
    assert.equal(listCards(cwd).length, 1);
    assert.equal(fs.existsSync(path.join(cwd, '.nativ', 'config.json')), false);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

if (failures > 0) process.exit(1);
