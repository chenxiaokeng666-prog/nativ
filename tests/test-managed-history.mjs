import assert from 'node:assert/strict';
import fs from 'node:fs';
import { managedState, stampManaged, shortHash } from '../dist/core/setup/types.js';
import { mergeHistory } from '../scripts/sync-plugin.mjs';

const history = JSON.parse(fs.readFileSync('templates/managed-history.json', 'utf8'));
const agentsHashes = history['AGENTS.md'];
assert.ok(agentsHashes.length > 1, 'history has several AGENTS.md versions');

const older = 'old body\n';
const olderHash = shortHash('old body');
const stale = 'newer body\n\n<!-- nativ:managed sha256=000000000000 -->\n';
assert.equal(managedState(stale), 'modified');
assert.equal(managedState(stale, [shortHash('newer body')]), 'pristine');
assert.equal(managedState(stampManaged(older), []), 'pristine');
assert.equal(managedState(stale.replace('newer', 'edited'), [shortHash('newer body'), olderHash]), 'modified');

assert.deepEqual(mergeHistory().missing, [], 'current templates are in the history');
console.log('managed history tests passed');
